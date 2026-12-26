import { describe, expect, it } from 'vitest';
import { camera, drag, correctFootprint, NO_CORRECTION } from '../components/util/video/camera.ts';
import { footprint, parseTelemetry, type LngLat, type Telemetry } from '../components/util/video/klv.ts';

/** A packet of the public sample https://samples.ffmpeg.org/MPEG2/mpegts-klv/ "Day Flight.mpg", zoomed in on a helipad */
const HELIPAD: Telemetry = {
    heading: 82.16250858319982,
    sensor: [-110.09151566312254, 54.67917621819264],
    altitude: 1533.4874494544902,
    centre: [-110.04648103846539, 54.749099353677174],
    centreElevation: -5.737392233157834,
    hfov: 0.3653009842069123,
    vfov: 0.20599679560540168,
    relativeAzimuth: 20.43118285490926,
    slantRange: 8350.28826453497,
};

/** Ground points and where a separate calculation puts them in the 1280 x 720 frame */
const POINTS: [LngLat, number, number][] = [
    [[-110.0462132692337, 54.749459684775445], 691.59, 256.84],
    [[-110.04646325111389, 54.749226858185075], 546.68, 327.49],
    [[-110.04676258563995, 54.74887761578949], 437.72, 430.32],
    [[-110.04661345481873, 54.7488033085082], 724.98, 440.83],
    [[-110.04662418365479, 54.7492058046508], 332.69, 341.30],
];

describe('camera', () => {
    it('places ground points where the reference calculation does', () => {
        const project = camera(HELIPAD)!;

        for (const [point, x, y] of POINTS) {
            const at = project(point)!;
            expect((at.x + 1) * 640).toBeCloseTo(x, 0);
            expect((at.y + 1) * 360).toBeCloseTo(y, 0);
        }
    });

    it('puts the frame centre in the middle of the picture', () => {
        const at = camera(HELIPAD)!(HELIPAD.centre!)!;

        expect(at.x).toBeCloseTo(0, 6);
        expect(at.y).toBeCloseTo(0, 6);
    });

    it('takes the height from the slant range, not the frame centre elevation', () => {
        const point = POINTS[0][0];
        const sent = camera(HELIPAD)!(point)!;
        const without = camera({ ...HELIPAD, slantRange: undefined })!(point)!;
        const right = camera({ ...HELIPAD, slantRange: undefined, centreElevation: 700 })!(point)!;

        // The sample's frame centre elevation is below sea level, the ground there is near 700 m
        expect(Math.abs(sent.y - right.y)).toBeLessThan(Math.abs(sent.y - without.y));
    });

    it('does not place a point behind the camera', () => {
        const [lon, lat] = HELIPAD.sensor!;

        expect(camera(HELIPAD)!([lon - 0.05, lat - 0.05])).toBeUndefined();
    });

    it('places points either side of the antimeridian', () => {
        const project = camera({
            sensor: [179.999, -44],
            centre: [-179.999, -44],
            altitude: 500,
            centreElevation: 0,
            hfov: 30,
        })!;

        expect(project([-179.999, -44])!.x).toBeCloseTo(0, 6);
        expect(Math.abs(project([180, -44])!.x)).toBeLessThan(0.1);
    });

    it('says nothing without a position to look at, a field of view or a height', () => {
        expect(camera({ ...HELIPAD, centre: undefined })).toBeUndefined();
        expect(camera({ ...HELIPAD, sensor: undefined })).toBeUndefined();
        expect(camera({ ...HELIPAD, hfov: undefined })).toBeUndefined();
        expect(camera({ ...HELIPAD, slantRange: undefined, altitude: undefined })).toBeUndefined();
        expect(camera({ ...HELIPAD, platform: 'ANDROID-TAK-ICU' })).toBeUndefined();
    });

    it('reads the slant range from a packet', () => {
        const packet = '060e2b34020b01010e010301010000008191020800046c8e2624431541010105023b1c060214260702002e0b03454f4e0c0e47656f64657469632057475338340d044dc41d7a0e04b1b558dc0f021f4d100200851102004b120410519ddd1304fbf860b61404fdfff60c1504006f338716040000016317044ddd893b1804b1bea6f419020b8128044ddd893b2904b1bea6f42a020b8138012b3904006d5ecf010234d1';
        const telemetry = parseTelemetry(Uint8Array.from(packet.match(/../g)!, (byte) => parseInt(byte, 16)))!;

        expect(telemetry.slantRange).toBeCloseTo(8484, 0);
    });
});

describe('drag', () => {
    const marker = POINTS[2][0];

    function dragged(to: { x: number; y: number }, telemetry = HELIPAD) {
        const from = camera(telemetry)!(marker)!;
        return drag(telemetry, 16 / 9, NO_CORRECTION, from, to);
    }

    it('keeps a dragged marker under the pointer', () => {
        const at = camera(HELIPAD, 16 / 9, dragged({ x: -0.1, y: 0.28 }))!(marker)!;

        expect(at.x).toBeCloseTo(-0.1, 9);
        expect(at.y).toBeCloseTo(0.28, 9);
    });

    it('arrives at the same place in one move or in many', () => {
        const from = camera(HELIPAD)!(marker)!;
        const to = { x: 0.4, y: -0.2 };
        let correction = NO_CORRECTION;
        let at = from;
        for (let step = 1; step <= 20; step++) {
            const next = { x: from.x + (to.x - from.x) * step / 20, y: from.y + (to.y - from.y) * step / 20 };
            correction = drag(HELIPAD, 16 / 9, correction, at, next);
            at = next;
        }

        expect(correction.right).toBeCloseTo(dragged(to).right, 12);
        expect(correction.down).toBeCloseTo(dragged(to).down, 12);
    });

    it('holds as the camera zooms: the same angle is half the pixels at twice the field of view', () => {
        const correction = dragged({ x: 0, y: 0 });
        const wide = { ...HELIPAD, hfov: HELIPAD.hfov! * 2, vfov: HELIPAD.vfov! * 2 };
        const moved = (telemetry: Telemetry) => {
            return camera(telemetry, 16 / 9, correction)!(marker)!.x - camera(telemetry)!(marker)!.x;
        };

        expect(moved(wide) / moved(HELIPAD)).toBeCloseTo(0.5, 4);
    });
});

describe('correctFootprint', () => {
    it('leaves a footprint alone without a correction', () => {
        const shape = footprint(HELIPAD)!;

        expect(correctFootprint(shape, HELIPAD, NO_CORRECTION)).toBe(shape);
    });

    it('moves the footprint so its middle is the ground now in the middle of the picture', () => {
        const shape = footprint(HELIPAD)!;
        const correction = { right: 0.0006, down: 0.0002 };
        const moved = correctFootprint(shape, HELIPAD, correction);
        const at = camera(HELIPAD, 16 / 9, correction)!(moved.centre)!;

        expect(at.x).toBeCloseTo(0, 2);
        expect(at.y).toBeCloseTo(0, 2);
        expect(moved.corners[0][0] - shape.corners[0][0]).toBeCloseTo(moved.centre[0] - shape.centre[0], 9);
        expect(moved.sensor).toEqual(shape.sensor);
    });
});
