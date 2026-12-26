use std::collections::HashMap;
use std::io::{self, ErrorKind};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use serialport::SerialPortType;
use tauri::AppHandle;

use crate::nmea::{sentence, Fix, Parser};

const BAUD_RATES: [u32; 5] = [9600, 4800, 19_200, 115_200, 38_400];
const PROBE: Duration = Duration::from_secs(2);
const SILENCE: Duration = Duration::from_secs(10);
const RESCAN: Duration = Duration::from_secs(3);
const MIN_EMIT: Duration = Duration::from_millis(900);
const MAX_LINE: usize = 1024;

#[derive(Clone, Debug, PartialEq)]
pub enum Source {
    System,
    Auto,
    Port(String),
}

impl Source {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "system" => Some(Self::System),
            "auto" => Some(Self::Auto),
            _ => value
                .strip_prefix("port:")
                .filter(|name| !name.is_empty())
                .map(|name| Self::Port(name.to_owned())),
        }
    }

    pub fn id(&self) -> String {
        match self {
            Self::System => "system".to_owned(),
            Self::Auto => "auto".to_owned(),
            Self::Port(name) => format!("port:{name}"),
        }
    }
}

struct Receiver {
    port: String,
    baud: u32,
    fix: Option<(Fix, Instant)>,
}

enum Read {
    // No other baud rate would open the port either
    Unopened,
    Silent,
    Reported,
}

pub struct Gps {
    source: Mutex<Source>,
    generation: AtomicU64,
    receiver: Mutex<Option<Receiver>>,
    errors: Mutex<HashMap<String, String>>,
}

struct Port {
    name: String,
    kind: &'static str,
    detail: Option<String>,
    // Opening a port toggles its control lines, which built-in UARTs and
    // modems may not tolerate, so only these are probed without being chosen.
    auto: bool,
}

fn ports() -> Vec<Port> {
    let mut ports: Vec<Port> = serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|port| {
            let (kind, detail, auto) = match port.port_type {
                SerialPortType::UsbPort(usb) => {
                    let mut detail: Vec<String> = [usb.manufacturer, usb.product].into_iter().flatten().collect();
                    detail.push(format!("{:04x}:{:04x}", usb.vid, usb.pid));
                    if let Some(serial) = usb.serial_number {
                        detail.push(format!("S/N {serial}"));
                    }

                    ("USB", Some(detail.join(" \u{b7} ")), true)
                }
                SerialPortType::BluetoothPort => ("Bluetooth", None, true),
                SerialPortType::PciPort => ("PCI", None, false),
                // Linux lists every unpopulated legacy UART here
                SerialPortType::Unknown if cfg!(target_os = "linux") => return None,
                SerialPortType::Unknown => ("Serial", None, cfg!(windows)),
            };

            // macOS exposes each device twice; cu.* is the one that opens without carrier
            if port.port_name.starts_with("/dev/tty.") {
                return None;
            }

            Some(Port {
                name: port.port_name,
                kind,
                detail,
                auto,
            })
        })
        .collect();

    ports.sort_by(|a, b| a.name.cmp(&b.name));
    ports
}

fn open_error(err: &serialport::Error) -> String {
    match err.kind() {
        serialport::ErrorKind::Io(ErrorKind::PermissionDenied) if cfg!(target_os = "linux") => {
            "permission denied. Install the CloudTAK udev rule or add your user to the dialout group, then replug the receiver".to_owned()
        }
        serialport::ErrorKind::NoDevice => "the port is in use by another program".to_owned(),
        _ => err.to_string(),
    }
}

// Returns once the stream ends or goes quiet; true if it carried NMEA.
fn pump(mut reader: impl io::Read, alive: impl Fn() -> bool, mut on_sentence: impl FnMut(Option<Fix>)) -> bool {
    let mut parser = Parser::default();
    let mut pending: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 512];
    let mut locked = false;
    let mut heard = Instant::now();

    while alive() {
        if heard.elapsed() > if locked { SILENCE } else { PROBE } {
            return locked;
        }

        let read = match reader.read(&mut chunk) {
            Ok(0) => return locked,
            Ok(read) => read,
            Err(err) if matches!(err.kind(), ErrorKind::TimedOut | ErrorKind::Interrupted) => continue,
            Err(_) => return locked,
        };

        pending.extend_from_slice(&chunk[..read]);

        while let Some(end) = pending.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = pending.drain(..=end).collect();
            let Ok(line) = std::str::from_utf8(&line) else { continue };

            let Some(body) = sentence(line) else { continue };

            locked = true;
            heard = Instant::now();

            on_sentence(parser.feed(body));
        }

        if pending.len() > MAX_LINE {
            pending.clear();
        }
    }

    locked
}

fn fix_json(fix: &Fix) -> Value {
    json!({
        "latitude": fix.latitude,
        "longitude": fix.longitude,
        "altitude": fix.altitude,
        "accuracy": fix.accuracy,
        "speed": fix.speed,
        "heading": fix.heading,
    })
}

impl Gps {
    pub fn new(source: Source) -> Arc<Self> {
        Arc::new(Self {
            source: Mutex::new(source),
            generation: AtomicU64::new(0),
            receiver: Mutex::new(None),
            errors: Mutex::new(HashMap::new()),
        })
    }

    pub fn select(&self, source: Source) {
        let mut current = self.source.lock().unwrap();

        if *current != source {
            *current = source;
            self.generation.fetch_add(1, Ordering::Relaxed);
        }
    }

    pub fn describe(&self) -> Value {
        let selected = self.source.lock().unwrap().clone();

        let errors = self.errors.lock().unwrap().clone();

        let mut ports: Vec<Value> = ports()
            .into_iter()
            .map(|port| {
                json!({
                    "id": Source::Port(port.name.clone()).id(),
                    "error": errors.get(&port.name),
                    "name": port.name,
                    "kind": port.kind,
                    "detail": port.detail,
                    "connected": true,
                })
            })
            .collect();

        if let Source::Port(name) = &selected {
            if !ports.iter().any(|port| port["name"] == name.as_str()) {
                ports.push(
                    json!({ "id": selected.id(), "name": name, "kind": "Serial", "detail": null, "connected": false }),
                );
            }
        }

        let receiver = self.receiver.lock().unwrap().as_ref().map(|receiver| {
            json!({
                "port": receiver.port,
                "baud": receiver.baud,
                "fix": receiver.fix.as_ref().map(|(fix, _)| fix_json(fix)),
                "age": receiver.fix.as_ref().map(|(_, at)| at.elapsed().as_secs()),
            })
        });

        json!({ "selected": selected.id(), "ports": ports, "receiver": receiver })
    }

    // False once the selected source has changed since `generation` was read
    fn current(&self, generation: u64) -> bool {
        self.generation.load(Ordering::Relaxed) == generation
    }

    // Runs one receiver until it stops reporting
    fn read_serial(&self, app: &AppHandle, name: &str, baud: u32, generation: u64) -> Read {
        let port = match serialport::new(name, baud).timeout(Duration::from_millis(250)).open() {
            Ok(port) => {
                self.errors.lock().unwrap().remove(name);
                port
            }
            Err(err) => {
                self.errors.lock().unwrap().insert(name.to_owned(), open_error(&err));
                return Read::Unopened;
            }
        };

        let mut emitted: Option<Instant> = None;

        let locked = pump(
            port,
            || self.current(generation),
            |fix| {
                let mut receiver = self.receiver.lock().unwrap();
                let receiver = receiver.get_or_insert_with(|| Receiver {
                    port: name.to_owned(),
                    baud,
                    fix: None,
                });

                let Some(fix) = fix else { return };
                receiver.fix = Some((fix.clone(), Instant::now()));

                if emitted.is_none_or(|at| at.elapsed() >= MIN_EMIT) {
                    emitted = Some(Instant::now());
                    crate::broadcast(app, "__cloudtakGps", &fix_json(&fix));
                }
            },
        );

        *self.receiver.lock().unwrap() = None;

        if locked {
            Read::Reported
        } else {
            Read::Silent
        }
    }

    pub fn spawn(self: &Arc<Self>, app: AppHandle) {
        let gps = self.clone();

        thread::spawn(move || loop {
            let generation = gps.generation.load(Ordering::Relaxed);

            let source = gps.source.lock().unwrap().clone();

            let names: Vec<String> = match source {
                Source::System => Vec::new(),
                Source::Auto => ports()
                    .into_iter()
                    .filter(|port| port.auto)
                    .map(|port| port.name)
                    .collect(),
                Source::Port(name) => vec![name],
            };

            for name in names {
                for baud in BAUD_RATES {
                    if !gps.current(generation)
                        || !matches!(gps.read_serial(&app, &name, baud, generation), Read::Silent)
                    {
                        break;
                    }
                }
            }

            let waited = Instant::now();
            while waited.elapsed() < RESCAN && gps.current(generation) {
                thread::sleep(Duration::from_millis(200));
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn pump_reads_fixes_across_noise() {
        let stream = concat!(
            "\u{0}\u{1}partial,4807.038\r\n",
            "$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47\r\n",
            "$GPGSV,1,1,00*79\r\n",
            "$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A\r\n",
        );

        let mut fixes = Vec::new();
        pump(
            Cursor::new(stream.as_bytes().to_vec()),
            || true,
            |fix| fixes.extend(fix),
        );

        assert_eq!(fixes.len(), 2);
        assert_eq!(fixes[1].altitude, Some(545.4));
        assert_eq!(fixes[1].heading, Some(84.4));
    }

    #[test]
    fn source_ids_round_trip() {
        assert_eq!(
            Source::parse("port:/dev/ttyUSB0"),
            Some(Source::Port("/dev/ttyUSB0".into()))
        );
        assert_eq!(Source::parse(&Source::Auto.id()), Some(Source::Auto));
        assert_eq!(Source::parse("port:"), None);
    }

    #[test]
    fn pump_stops_when_disabled() {
        struct Endless;

        impl io::Read for Endless {
            fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
                buf[0] = b'x';
                Ok(1)
            }
        }

        let mut fixes = 0;
        pump(Endless, || false, |_| fixes += 1);

        assert_eq!(fixes, 0);
    }
}
