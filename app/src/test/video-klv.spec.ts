import { describe, expect, it } from 'vitest';
import { footprint, parseTelemetry } from '../components/util/video/klv.ts';
import type { Quad, Telemetry } from '../components/util/video/klv.ts';

const hex = (value: string) => Uint8Array.from(value.match(/../g)!, (byte) => parseInt(byte, 16));

/** A real packet, from the public sample https://samples.ffmpeg.org/MPEG2/mpegts-klv/ "Day Flight.mpg" */
const SAMPLE = '060e2b34020b01010e010301010000008191020800046c8e2624431541010105023b1c060214260702002e0b03454f4e0c0e47656f64657469632057475338340d044dc41d7a0e04b1b558dc0f021f4d100200851102004b120410519ddd1304fbf860b61404fdfff60c1504006f338716040000016317044ddd893b1804b1bea6f419020b8128044ddd893b2904b1bea6f42a020b8138012b3904006d5ecf010234d1';

const KEY = '060e2b34020b01010e01030101000000';

/** A local set holding `items`, closed with its checksum */
function packet(items: Record<number, Uint8Array>): Uint8Array {
    const body = Object.entries(items).flatMap(([tag, value]) => [Number(tag), value.length, ...value]);
    body.push(1, 2);
    const head = [...hex(KEY), 0x81, body.length + 2, ...body];
    const sum = head.reduce((total, byte, i) => (total + (byte << (8 * ((i + 1) % 2)))) & 0xffff, 0);
    return Uint8Array.from([...head, sum >> 8, sum & 0xff]);
}

/** `value` of +/- `range` as a signed integer of `bytes` bytes */
function signed(value: number, range: number, bytes: number): Uint8Array {
    const scaled = Math.round(value / range * (2 ** (8 * bytes - 1) - 1));
    const out = new Uint8Array(bytes);
    new DataView(out.buffer)[bytes === 4 ? 'setInt32' : 'setInt16'](0, scaled);
    return out;
}

const near = (actual: Quad, expected: Quad, degrees = 1e-5) => {
    actual.forEach((corner, i) => {
        expect(Math.abs(corner[0] - expected[i][0])).toBeLessThan(degrees);
        expect(Math.abs(corner[1] - expected[i][1])).toBeLessThan(degrees);
    });
};

const SQUARE: Quad = [[174.001, -41.001], [174.002, -41.001], [174.002, -41.002], [174.001, -41.002]];

describe('parseTelemetry', () => {
    it('reads a packet from a real aircraft', () => {
        const telemetry = parseTelemetry(hex(SAMPLE))!;

        expect(telemetry.sensor![0]).toBeCloseTo(-110.09758, 4);
        expect(telemetry.sensor![1]).toBeCloseTo(54.67927, 4);
        expect(telemetry.centre![0]).toBeCloseTo(-110.04647, 4);
        expect(telemetry.centre![1]).toBeCloseTo(54.74909, 4);
        expect(telemetry.altitude).toBeCloseTo(1533, 0);
        expect(telemetry.centreElevation).toBeCloseTo(-6, 0);
        expect(telemetry.hfov).toBeCloseTo(0.4, 1);
        expect(telemetry.corners).toBeUndefined();
    });

    it('drops a packet whose checksum does not match', () => {
        const damaged = hex(SAMPLE);
        damaged[40] ^= 0xff;

        expect(parseTelemetry(damaged)).toBeUndefined();
    });

    it('drops anything which is not a complete local set', () => {
        expect(parseTelemetry(new Uint8Array(64))).toBeUndefined();
        expect(parseTelemetry(hex(SAMPLE).subarray(0, 60))).toBeUndefined();
    });

    it('finds the set behind a transport header', () => {
        expect(parseTelemetry(Uint8Array.from([0, 1, 2, 3, 4, ...hex(SAMPLE)]))).toBeDefined();
    });

    it('reads full corner coordinates (tags 82 to 89)', () => {
        const items: Record<number, Uint8Array> = {};
        SQUARE.forEach(([lon, lat], i) => {
            items[82 + 2 * i] = signed(lat, 90, 4);
            items[83 + 2 * i] = signed(lon, 180, 4);
        });

        near(parseTelemetry(packet(items))!.corners!, SQUARE);
    });

    it('reads corners given as offsets from the frame centre (tags 26 to 33)', () => {
        const centre = [174.0015, -41.0015];
        const items: Record<number, Uint8Array> = {
            23: signed(centre[1], 90, 4),
            24: signed(centre[0], 180, 4)
        };
        SQUARE.forEach(([lon, lat], i) => {
            items[26 + 2 * i] = signed(lat - centre[1], 0.075, 2);
            items[27 + 2 * i] = signed(lon - centre[0], 0.075, 2);
        });

        near(parseTelemetry(packet(items))!.corners!, SQUARE);
    });
});

describe('footprint', () => {
    // 500 m above a point 500 m to the north: looking 45 degrees down
    const camera: Telemetry = {
        sensor: [174, -41 - 500 / 110950],
        centre: [174, -41],
        altitude: 500,
        hfov: 40,
        vfov: 30
    };

    it('uses the corners the feed sends', () => {
        expect(footprint({ corners: SQUARE, centre: [174.0015, -41.0015] })!.corners).toEqual(SQUARE);
    });

    it('ignores corners from the feed which are far from where the camera looks', () => {
        expect(footprint({ corners: SQUARE, centre: [175, -41] })).toBeUndefined();
        expect(footprint({ corners: [[170, -40], [178, -40], [178, -44], [170, -44]] })).toBeUndefined();
    });

    it('keeps a picture across 180° in one piece', () => {
        const drawn = footprint({
            corners: [[179.999, -44], [-179.999, -44], [-179.999, -44.001], [179.999, -44.001]],
            sensor: [-179.99, -44]
        })!;

        near(drawn.corners, [[179.999, -44], [180.001, -44], [180.001, -44.001], [179.999, -44.001]]);
        expect(drawn.centre[0]).toBeCloseTo(180, 5);
        expect(drawn.sensor![0]).toBeCloseTo(180.01, 5);
    });

    it('works out the corners when the feed sends none', () => {
        // Cross-checked against a separate implementation on the sample packet
        near(footprint(parseTelemetry(hex(SAMPLE))!)!.corners, [
            [-110.046337, 54.749905],
            [-110.045547, 54.749711],
            [-110.046594, 54.748295],
            [-110.047368, 54.748485]
        ], 3e-5);
    });

    it('widens a computed footprint with distance', () => {
        const [topLeft, topRight, bottomRight, bottomLeft] = footprint(camera)!.corners;

        expect(topRight[0] - topLeft[0]).toBeGreaterThan(bottomRight[0] - bottomLeft[0]);
        expect(topLeft[1]).toBeGreaterThan(bottomLeft[1]);
        expect(topLeft[0]).toBeLessThan(174);
    });

    it('takes the height of the picture from its shape when there is no vertical field of view', () => {
        const feed = { ...camera, vfov: undefined };
        const depth = (aspect: number) => {
            const [topLeft, , , bottomLeft] = footprint(feed, aspect)!.corners;
            return topLeft[1] - bottomLeft[1];
        };

        expect(depth(9 / 16)).toBeGreaterThan(depth(16 / 9));
    });

    it('orients a straight down view by the bearing of the camera', () => {
        const [topLeft, topRight] = footprint({ ...camera, sensor: [174, -41], heading: 90 })!.corners;

        // Facing east, the top of the picture is to the east and its left side to the north
        expect(topLeft[0]).toBeGreaterThan(174);
        expect(topLeft[1]).toBeGreaterThan(topRight[1]);
    });

    it('gives none when part of the picture is above the horizon', () => {
        expect(footprint({ ...camera, altitude: 20 })).toBeUndefined();
    });

    it('gives none without enough to work from', () => {
        expect(footprint({ sensor: camera.sensor, centre: camera.centre, altitude: 500 })).toBeUndefined();
        expect(footprint({})).toBeUndefined();
    });

    it('ignores the placeholder corners of TAK ICU', () => {
        expect(footprint({ platform: 'ANDROID-TAK-ICU', corners: SQUARE })).toBeUndefined();
    });
});
