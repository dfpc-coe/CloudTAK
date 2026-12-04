// Garmin USB receivers (GPS 18x USB and other 091e:0003 units) speak the
// binary Garmin USB protocol rather than NMEA: after a session handshake the
// unit streams one D800 position/velocity record a second.

use std::time::{Duration, Instant};

use nusb::descriptors::TransferType;
use nusb::transfer::{Bulk, Direction, In, Interrupt, Out};
use nusb::{DeviceInfo, MaybeFuture};

use crate::nmea::Fix;

pub const NAME: &str = "Garmin USB GPS";

const VENDOR: u16 = 0x091e;
const PRODUCT: u16 = 0x0003;

const LAYER_USB: u8 = 0;
const LAYER_APPLICATION: u8 = 20;

const PID_START_SESSION: u16 = 5;
const PID_SESSION_STARTED: u16 = 6;
const PID_COMMAND: u16 = 10;
const PID_PVT: u16 = 51;

const COMMAND_START_PVT: u16 = 49;
const COMMAND_STOP_PVT: u16 = 50;

const HEADER: usize = 12;
const MAX_DATA: usize = 4096;
const PVT_LEN: usize = 64;

const IO_TIMEOUT: Duration = Duration::from_secs(1);
const SILENCE: Duration = Duration::from_secs(10);
const SESSION_ATTEMPTS: usize = 3;

pub fn is_garmin(vendor: u16, product: u16) -> bool {
    vendor == VENDOR && product == PRODUCT
}

pub fn find() -> Option<DeviceInfo> {
    nusb::list_devices()
        .wait()
        .ok()?
        .find(|device| is_garmin(device.vendor_id(), device.product_id()))
}

pub fn detail(device: &DeviceInfo) -> String {
    let mut detail: Vec<String> = [device.manufacturer_string(), device.product_string()]
        .into_iter()
        .flatten()
        .map(str::to_owned)
        .collect();

    detail.push(format!("{VENDOR:04x}:{PRODUCT:04x}"));
    detail.push("Garmin binary protocol".to_owned());
    detail.join(" \u{b7} ")
}

#[derive(Debug, PartialEq)]
struct Packet {
    layer: u8,
    id: u16,
    data: Vec<u8>,
}

fn packet(layer: u8, id: u16, data: &[u8]) -> Vec<u8> {
    let mut bytes = vec![0u8; HEADER];
    bytes[0] = layer;
    bytes[4..6].copy_from_slice(&id.to_le_bytes());
    bytes[8..12].copy_from_slice(&(data.len() as u32).to_le_bytes());
    bytes.extend_from_slice(data);
    bytes
}

// A record is larger than one interrupt packet, so it can arrive in pieces
#[derive(Default)]
struct Framer {
    pending: Vec<u8>,
}

impl Framer {
    fn push(&mut self, bytes: &[u8]) {
        self.pending.extend_from_slice(bytes);
    }

    fn next(&mut self) -> Option<Packet> {
        if self.pending.len() < HEADER {
            return None;
        }

        let layer = self.pending[0];
        let size = u32::from_le_bytes(self.pending[8..12].try_into().unwrap()) as usize;

        if !matches!(layer, LAYER_USB | LAYER_APPLICATION) || size > MAX_DATA {
            self.pending.clear();
            return None;
        }

        if self.pending.len() < HEADER + size {
            return None;
        }

        let bytes: Vec<u8> = self.pending.drain(..HEADER + size).collect();

        Some(Packet {
            layer,
            id: u16::from_le_bytes([bytes[4], bytes[5]]),
            data: bytes[HEADER..].to_vec(),
        })
    }
}

fn f32_at(data: &[u8], at: usize) -> f64 {
    f32::from_le_bytes(data[at..at + 4].try_into().unwrap()) as f64
}

fn f64_at(data: &[u8], at: usize) -> f64 {
    f64::from_le_bytes(data[at..at + 8].try_into().unwrap())
}

// D800: alt, epe, eph, epv (f32), fix (u16), tow (f64), lat, lon (f64
// radians), east, north, up (f32 m/s), msl_hght (f32), leap seconds, week days
fn pvt(data: &[u8]) -> Option<Fix> {
    if data.len() < PVT_LEN {
        return None;
    }

    // 0 and 1 are unusable and invalid, 2 and up are 2D, 3D and differential
    let fix = u16::from_le_bytes([data[16], data[17]]);
    if fix < 2 {
        return None;
    }

    let latitude = f64_at(data, 26).to_degrees();
    let longitude = f64_at(data, 34).to_degrees();

    if !(-90.0..=90.0).contains(&latitude) || !(-180.0..=180.0).contains(&longitude) {
        return None;
    }

    let east = f32_at(data, 42);
    let north = f32_at(data, 46);
    let speed = east.hypot(north);

    Some(Fix {
        latitude,
        longitude,
        // alt is above the ellipsoid; msl_hght is the ellipsoid above sea level
        altitude: (fix != 2 && fix != 4).then_some(f32_at(data, 0) + f32_at(data, 54)),
        accuracy: Some(f32_at(data, 8)).filter(|eph| eph.is_finite() && *eph > 0.0),
        speed: Some(speed).filter(|speed| speed.is_finite()),
        heading: (speed.is_finite() && speed > 0.2).then(|| east.atan2(north).to_degrees().rem_euclid(360.0)),
    })
}

// Returns once the unit goes quiet or disconnects; true if a session opened.
pub fn read(
    device: &DeviceInfo,
    alive: impl Fn() -> bool,
    mut on_record: impl FnMut(Option<Fix>),
) -> Result<bool, String> {
    let device = device.open().wait().map_err(|err| err.to_string())?;

    // Linux binds its garmin_gps serial driver to the unit
    let interface = if cfg!(target_os = "linux") {
        device.detach_and_claim_interface(0).wait()
    } else {
        device.claim_interface(0).wait()
    };

    let interface = interface.map_err(|err| err.to_string())?;

    let Some(descriptor) = interface.descriptor() else {
        return Ok(false);
    };

    let address = |kind: TransferType, direction: Direction| {
        descriptor
            .endpoints()
            .find(|endpoint| endpoint.transfer_type() == kind && endpoint.direction() == direction)
            .map(|endpoint| endpoint.address())
    };

    let (Some(out), Some(interrupt)) = (
        address(TransferType::Bulk, Direction::Out),
        address(TransferType::Interrupt, Direction::In),
    ) else {
        return Ok(false);
    };

    let (Ok(mut out), Ok(mut interrupt)) = (
        interface.endpoint::<Bulk, Out>(out),
        interface.endpoint::<Interrupt, In>(interrupt),
    ) else {
        return Ok(false);
    };

    let mut send = |layer: u8, id: u16, data: &[u8]| {
        out.transfer_blocking(packet(layer, id, data).into(), IO_TIMEOUT)
            .status
            .is_ok()
    };

    let chunk = interrupt.max_packet_size() * 4;
    let mut framer = Framer::default();
    let mut started = false;
    let mut attempts = 0;
    let mut heard = Instant::now();

    while alive() {
        if !started && heard.elapsed() >= IO_TIMEOUT.mul_f64(attempts as f64) {
            if attempts == SESSION_ATTEMPTS || !send(LAYER_USB, PID_START_SESSION, &[]) {
                return Ok(false);
            }

            attempts += 1;
        }

        if started && heard.elapsed() > SILENCE {
            break;
        }

        while interrupt.pending() < 2 {
            let buffer = interrupt.allocate(chunk);
            interrupt.submit(buffer);
        }

        let Some(done) = interrupt.wait_next_complete(Duration::from_millis(250)) else {
            continue;
        };

        if done.status.is_err() {
            break;
        }

        framer.push(&done.buffer[..done.actual_len]);

        while let Some(packet) = framer.next() {
            match (packet.layer, packet.id) {
                (LAYER_USB, PID_SESSION_STARTED) if !started => {
                    if !send(LAYER_APPLICATION, PID_COMMAND, &COMMAND_START_PVT.to_le_bytes()) {
                        return Ok(false);
                    }

                    started = true;
                    heard = Instant::now();
                }
                (LAYER_APPLICATION, PID_PVT) if started => {
                    heard = Instant::now();
                    on_record(pvt(&packet.data));
                }
                _ => {}
            }
        }
    }

    if started {
        send(LAYER_APPLICATION, PID_COMMAND, &COMMAND_STOP_PVT.to_le_bytes());
    }

    Ok(started)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(fix: u16) -> Vec<u8> {
        let mut data = vec![0u8; PVT_LEN];
        data[0..4].copy_from_slice(&1500.0f32.to_le_bytes());
        data[8..12].copy_from_slice(&3.5f32.to_le_bytes());
        data[16..18].copy_from_slice(&fix.to_le_bytes());
        data[26..34].copy_from_slice(&39.0f64.to_radians().to_le_bytes());
        data[34..42].copy_from_slice(&(-108.5f64).to_radians().to_le_bytes());
        data[42..46].copy_from_slice(&3.0f32.to_le_bytes());
        data[46..50].copy_from_slice(&0.0f32.to_le_bytes());
        data[54..58].copy_from_slice(&(-17.0f32).to_le_bytes());
        data
    }

    #[test]
    fn packet_layout() {
        let bytes = packet(LAYER_APPLICATION, PID_COMMAND, &COMMAND_START_PVT.to_le_bytes());

        assert_eq!(bytes, [20, 0, 0, 0, 10, 0, 0, 0, 2, 0, 0, 0, 49, 0]);
    }

    #[test]
    fn framer_reassembles_split_records() {
        let mut stream = packet(LAYER_USB, PID_SESSION_STARTED, &[1, 2, 3, 4]);
        stream.extend(packet(LAYER_APPLICATION, PID_PVT, &record(3)));

        let mut framer = Framer::default();
        let mut packets = Vec::new();

        for piece in stream.chunks(64) {
            framer.push(piece);
            while let Some(packet) = framer.next() {
                packets.push(packet);
            }
        }

        assert_eq!(packets.len(), 2);
        assert_eq!(packets[0].id, PID_SESSION_STARTED);
        assert_eq!(packets[1].data, record(3));
    }

    #[test]
    fn framer_drops_garbage() {
        let mut framer = Framer::default();
        framer.push(&[0xff; 40]);

        assert_eq!(framer.next(), None);
        assert!(framer.pending.is_empty());
    }

    #[test]
    fn decodes_pvt() {
        let fix = pvt(&record(3)).unwrap();

        assert!((fix.latitude - 39.0).abs() < 1e-9);
        assert!((fix.longitude + 108.5).abs() < 1e-9);
        assert_eq!(fix.altitude, Some(1483.0));
        assert_eq!(fix.accuracy, Some(3.5));
        assert_eq!(fix.speed, Some(3.0));
        assert!((fix.heading.unwrap() - 90.0).abs() < 1e-4);
    }

    #[test]
    fn pvt_without_a_fix_or_altitude() {
        assert_eq!(pvt(&record(0)), None);
        assert_eq!(pvt(&record(1)), None);
        assert_eq!(pvt(&record(2)).unwrap().altitude, None);
        assert_eq!(pvt(&[0u8; 10]), None);
    }
}
