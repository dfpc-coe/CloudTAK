import type { Feature } from '../../../types.ts';

export type CameraSensor = NonNullable<Feature['properties']['sensor']>;

/** Field of view across the long edge of a typical phone main camera */
export const CAMERA_LONG_FOV = 65;

export const CAMERA_RANGE = 100;

function shortFov(long: number, short: number): number {
    const half = Math.tan(CAMERA_LONG_FOV / 2 * Math.PI / 180) * (short / long);
    return Math.round(2 * Math.atan(half) * 180 / Math.PI);
}

/** Smallest angle in degrees between two compass headings */
export function headingDelta(a: number, b: number): number {
    return Math.abs(((a - b) % 360 + 540) % 360 - 180);
}

/**
 * Sensor block describing where a phone camera is looking. `heading` is the
 * compass heading of the back of the device, the front camera faces opposite
 */
export function cameraSensor(
    heading: number,
    facing: 'environment' | 'user',
    frame: { width?: number, height?: number } = {}
): CameraSensor {
    const width = frame.width || 16;
    const height = frame.height || 9;
    const long = Math.max(width, height);
    const short = Math.min(width, height);
    const narrow = shortFov(long, short);

    const azimuth = (Math.round(heading + (facing === 'user' ? 180 : 0)) % 360 + 360) % 360;

    return {
        type: 'Camera',
        azimuth,
        fov: width >= height ? CAMERA_LONG_FOV : narrow,
        vfov: width >= height ? narrow : CAMERA_LONG_FOV,
        range: CAMERA_RANGE
    };
}
