import { describe, expect, it } from 'vitest';
import { cameraSensor, headingDelta, CAMERA_LONG_FOV, CAMERA_RANGE } from '../components/util/video/sensor.ts';

describe('cameraSensor', () => {
    it('points the back camera along the device heading', () => {
        expect(cameraSensor(90.4, 'environment', { width: 1280, height: 720 })).toEqual({
            type: 'Camera',
            azimuth: 90,
            fov: CAMERA_LONG_FOV,
            vfov: 39,
            range: CAMERA_RANGE
        });
    });

    it('points the front camera the opposite way', () => {
        expect(cameraSensor(270, 'user').azimuth).toBe(90);
        expect(cameraSensor(10, 'user').azimuth).toBe(190);
    });

    it('narrows the horizontal field of view for a portrait frame', () => {
        const sensor = cameraSensor(0, 'environment', { width: 720, height: 1280 });

        expect(sensor.fov).toBe(39);
        expect(sensor.vfov).toBe(CAMERA_LONG_FOV);
    });

    it('wraps the azimuth into 0-359', () => {
        expect(cameraSensor(359.8, 'environment').azimuth).toBe(0);
    });
});

describe('headingDelta', () => {
    it('measures across north', () => {
        expect(headingDelta(359, 1)).toBe(2);
        expect(headingDelta(1, 359)).toBe(2);
        expect(headingDelta(90, 270)).toBe(180);
    });
});
