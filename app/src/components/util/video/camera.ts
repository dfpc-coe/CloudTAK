/**
 * Where a point on the ground falls in a video's picture, worked out from its KLV:
 * a camera at the sensor, aimed at the frame centre, with the horizon level as a
 * stabilised gimbal keeps it. The ground is taken as level with the frame centre
 */
import { PLACEHOLDER_PLATFORMS, type LngLat, type Telemetry } from './klv.ts';

/** In half pictures from the middle: -1 to 1 is in the picture, x to the right, y down */
export type PicturePoint = { x: number; y: number };

export type Camera = (point: LngLat) => PicturePoint | undefined;

const SEMI_MAJOR = 6378137;
const ECCENTRICITY_SQUARED = 0.00669437999014;
const EARTH_RADIUS = 6371000;
const RADIANS = Math.PI / 180;

/** Metres east and north of `origin` */
function offset(origin: LngLat, point: LngLat): [number, number] {
    const sin = Math.sin(origin[1] * RADIANS);
    const flattening = 1 - ECCENTRICITY_SQUARED * sin * sin;
    const meridian = SEMI_MAJOR * (1 - ECCENTRICITY_SQUARED) / flattening ** 1.5;
    const normal = SEMI_MAJOR / Math.sqrt(flattening);
    // The short way round, for a picture which straddles the antimeridian
    const lon = ((point[0] - origin[0] + 540) % 360) - 180;
    return [lon * RADIANS * normal * Math.cos(origin[1] * RADIANS), (point[1] - origin[1]) * RADIANS * meridian];
}

const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * @param aspect width / height of the video, used when the feed has no vertical field of view
 * @returns undefined if the feed does not say enough to place anything in the picture
 */
export function camera(telemetry: Telemetry, aspect = 16 / 9): Camera | undefined {
    const { sensor, centre, altitude, hfov, vfov, slantRange } = telemetry;
    if (!sensor || !centre || !hfov) return;
    if (telemetry.platform && PLACEHOLDER_PLATFORMS.has(telemetry.platform)) return;

    const [east, north] = offset(sensor, centre);
    const distance = Math.hypot(east, north);

    // The slant range says how far the camera is above the ground it looks at. The
    // frame centre elevation says so too, but some feeds send it badly wrong
    let drop: number | undefined;
    if (slantRange !== undefined && slantRange > distance) {
        drop = Math.sqrt(slantRange ** 2 - distance ** 2);
    } else if (altitude !== undefined) {
        drop = altitude - (telemetry.centreElevation ?? 0);
    }
    if (drop === undefined || drop <= 1) return;

    const length = Math.hypot(distance, drop);
    const forward = [east / length, north / length, -drop / length];

    // Looking straight down there is no horizon to take "right" from, so use the camera's bearing
    let right = [forward[1], -forward[0], 0];
    if (Math.hypot(...right) < 0.02) {
        const bearing = ((telemetry.heading ?? 0) + (telemetry.relativeAzimuth ?? 0)) * RADIANS;
        right = [Math.cos(bearing), -Math.sin(bearing), 0];
    }
    const size = Math.hypot(...right);
    right = right.map((v) => v / size);

    const up = [
        right[1] * forward[2] - right[2] * forward[1],
        right[2] * forward[0] - right[0] * forward[2],
        right[0] * forward[1] - right[1] * forward[0]
    ];
    const across = Math.tan(hfov / 2 * RADIANS);
    const down = vfov ? Math.tan(vfov / 2 * RADIANS) : across / aspect;

    return (point) => {
        const [e, n] = offset(sensor, point);
        // The earth curves away from the level of the frame centre
        const ray = [e, n, -drop + (distance ** 2 - e * e - n * n) / (2 * EARTH_RADIUS)];
        const depth = dot(ray, forward);
        if (depth <= 0) return;
        return { x: dot(ray, right) / depth / across, y: -dot(ray, up) / depth / down };
    };
}
