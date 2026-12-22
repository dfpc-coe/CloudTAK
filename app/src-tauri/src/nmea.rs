const KNOTS_TO_MS: f64 = 0.514_444;

// Rough single-receiver range error used to turn HDOP into metres
const HDOP_TO_METERS: f64 = 5.0;

#[derive(Clone, Debug, PartialEq)]
pub struct Fix {
    pub latitude: f64,
    pub longitude: f64,
    pub altitude: Option<f64>,
    pub accuracy: Option<f64>,
    pub speed: Option<f64>,
    pub heading: Option<f64>,
}

// GGA carries altitude and HDOP, RMC carries speed and course; each fix
// reports the most recent value of the fields its own sentence lacks.
#[derive(Default)]
pub struct Parser {
    altitude: Option<f64>,
    accuracy: Option<f64>,
    speed: Option<f64>,
    heading: Option<f64>,
}

// The body of a line that is an NMEA sentence with a valid checksum
pub fn sentence(line: &str) -> Option<&str> {
    let (body, sum) = line.trim().strip_prefix('$')?.split_once('*')?;
    let expected = u8::from_str_radix(sum.get(..2)?, 16).ok()?;
    let actual = body.bytes().fold(0u8, |acc, byte| acc ^ byte);

    (expected == actual).then_some(body)
}

fn coordinate(value: &str, hemisphere: &str) -> Option<f64> {
    let raw: f64 = value.parse().ok()?;
    let degrees = (raw / 100.0).floor();
    let decimal = degrees + (raw - degrees * 100.0) / 60.0;

    match hemisphere {
        "N" | "E" => Some(decimal),
        "S" | "W" => Some(-decimal),
        _ => None,
    }
}

fn number(value: &str) -> Option<f64> {
    value.parse().ok()
}

impl Parser {
    pub fn feed(&mut self, body: &str) -> Option<Fix> {
        let fields: Vec<&str> = body.split(',').collect();

        let (latitude, longitude) = match fields.first()?.get(2..)? {
            "GGA" if fields.len() > 9 => {
                if fields[6].is_empty() || fields[6] == "0" {
                    return None;
                }

                self.accuracy = number(fields[8]).map(|hdop| hdop * HDOP_TO_METERS);
                self.altitude = number(fields[9]);

                (coordinate(fields[2], fields[3])?, coordinate(fields[4], fields[5])?)
            }
            "RMC" if fields.len() > 8 => {
                if fields[2] != "A" {
                    return None;
                }

                self.speed = number(fields[7]).map(|knots| knots * KNOTS_TO_MS);
                self.heading = number(fields[8]);

                (coordinate(fields[3], fields[4])?, coordinate(fields[5], fields[6])?)
            }
            _ => return None,
        };

        Some(Fix {
            latitude,
            longitude,
            altitude: self.altitude,
            accuracy: self.accuracy,
            speed: self.speed,
            heading: self.heading,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GGA: &str = "$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47";
    const RMC: &str = "$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A";

    fn feed(parser: &mut Parser, line: &str) -> Option<Fix> {
        parser.feed(sentence(line)?)
    }

    #[test]
    fn parses_gga() {
        let fix = feed(&mut Parser::default(), GGA).unwrap();

        assert!((fix.latitude - 48.1173).abs() < 1e-4);
        assert!((fix.longitude - 11.516_666).abs() < 1e-4);
        assert_eq!(fix.altitude, Some(545.4));
        assert_eq!(fix.accuracy, Some(4.5));
        assert_eq!(fix.speed, None);
    }

    #[test]
    fn rmc_keeps_gga_fields() {
        let mut parser = Parser::default();
        feed(&mut parser, GGA).unwrap();
        let fix = feed(&mut parser, &format!("{RMC}\r\n")).unwrap();

        assert_eq!(fix.altitude, Some(545.4));
        assert_eq!(fix.heading, Some(84.4));
        assert!((fix.speed.unwrap() - 11.5235).abs() < 1e-3);
    }

    #[test]
    fn southern_and_western_hemispheres_are_negative() {
        let fix = feed(
            &mut Parser::default(),
            "$GNRMC,001031.00,A,4404.13993,S,12118.86023,W,0.146,,100117,,,A*66",
        )
        .unwrap();

        assert!(fix.latitude < -44.0 && fix.longitude < -121.0);
        assert_eq!(fix.heading, None);
    }

    #[test]
    fn rejects_bad_checksum_and_void_fixes() {
        let mut parser = Parser::default();

        assert!(feed(&mut parser, &GGA.replace("*47", "*48")).is_none());
        assert!(feed(&mut parser, "$GPRMC,123519,V,,,,,,,230394,,*33").is_none());
        assert!(feed(&mut parser, "$GPGGA,123519,,,,,0,00,,,M,,M,,*6B").is_none());
        assert!(feed(&mut parser, "garbage").is_none());
        assert!(sentence("$GPGGA,123519*00").is_none());
    }
}
