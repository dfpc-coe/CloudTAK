/**
 * Where a point on the ground falls in a video's picture, worked out from its KLV:
 * a camera at the sensor, aimed at the frame centre, with the horizon level as a
 * stabilised gimbal keeps it. The ground is taken as level with the frame centre
 */
import { PLACEHOLDER_PLATFORMS, type Footprint, type LngLat, type Quad, type Telemetry } from './klv.ts';

/** In half pictures from the middle: -1 to 1 is in the picture, x to the right, y down */
export type PicturePoint = { x: number; y: number };

export type Camera = (point: LngLat) => PicturePoint | undefined;

/**
 * How far a viewer has moved things in the picture, as angles in radians seen
 * from the camera. Angles hold as the camera zooms, where pixels would not
 */
export type Correction = { right: number; down: number };

export const NO_CORRECTION: Correction = { right: 0, down: 0 };

const SEMI_MAJOR = 6378137;
const ECCENTRICITY_SQUARED = 0.00669437999014;
const EARTH_RADIUS = 6371000;
const RADIANS = Math.PI / 180;

/** Markers are shown at least this far out, however close the camera looks */
const MIN_RANGE_M = 5000;
/** and this many times further than what is in the middle of the picture */
const RANGE_PER_LOOK = 3;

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

type Aim = {
    sensor: LngLat;
    /** Metres of ground between the camera and the frame centre, and how far below the camera that is */
    distance: number;
    drop: number;
    forward: number[];
    right: number[];
    up: number[];
    /** Tangents of half the field of view */
    across: number;
    down: number;
};

/**
 * @param aspect width / height of the video, used when the feed has no vertical field of view
 * @returns undefined if the feed does not say enough to place anything in the picture
 */
function aim(telemetry: Telemetry, aspect: number): Aim | undefined {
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

    return { sensor, distance, drop, forward, right, up, across, down };
}

export function camera(telemetry: Telemetry, aspect = 16 / 9, correction = NO_CORRECTION): Camera | undefined {
    const view = aim(telemetry, aspect);
    if (!view) return;
    const { sensor, distance, drop, forward, right, up, across, down } = view;

    return (point) => {
        const [e, n] = offset(sensor, point);
        // The earth curves away from the level of the frame centre
        const ray = [e, n, -drop + (distance ** 2 - e * e - n * n) / (2 * EARTH_RADIUS)];
        const depth = dot(ray, forward);
        if (depth <= 0) return;
        const sideways = Math.atan2(dot(ray, right), depth) + correction.right;
        const downwards = Math.atan2(-dot(ray, up), depth) + correction.down;
        if (Math.abs(sideways) >= Math.PI / 2 || Math.abs(downwards) >= Math.PI / 2) return;
        return { x: Math.tan(sideways) / across, y: Math.tan(downwards) / down };
    };
}

/** How many metres of ground the picture spans from side to side at the frame centre */
export function pictureWidth(telemetry: Telemetry): number | undefined {
    const view = aim(telemetry, 16 / 9);
    if (!view) return;
    return 2 * Math.hypot(view.distance, view.drop) * view.across;
}

/**
 * How far over the ground from the camera a point may be and still be marked.
 * A direction alone would take in everything behind what the camera looks at, to
 * the far end of the country, so the range follows how far it looks, and stops
 * at the horizon
 */
export function markerRange(telemetry: Telemetry): ((point: LngLat) => boolean) | undefined {
    const view = aim(telemetry, 16 / 9);
    if (!view) return;

    const { sensor, distance, drop } = view;
    // Over ground below the camera's, its height above sea level sees further
    const horizon = Math.sqrt(2 * EARTH_RADIUS * Math.max(drop, telemetry.altitude ?? 0));
    const range = Math.min(horizon, Math.max(MIN_RANGE_M, RANGE_PER_LOOK * Math.hypot(distance, drop)));

    return (point) => Math.hypot(...offset(sensor, point)) <= range;
}

/** The correction after what was at `from` in the picture has been dragged to `to` */
export function drag(
    telemetry: Telemetry,
    aspect: number | undefined,
    correction: Correction,
    from: PicturePoint,
    to: PicturePoint
): Correction {
    const view = aim(telemetry, aspect ?? 16 / 9);
    if (!view) return correction;
    return {
        right: correction.right + Math.atan(to.x * view.across) - Math.atan(from.x * view.across),
        down: correction.down + Math.atan(to.y * view.down) - Math.atan(from.y * view.down)
    };
}

/**
 * A footprint moved by the correction: as far as the ground under the middle of
 * the picture moves, which is close enough for the small angles a feed is out by
 */
export function correctFootprint(
    footprint: Footprint,
    telemetry: Telemetry,
    correction: Correction,
    aspect = 16 / 9
): Footprint {
    if (!correction.right && !correction.down) return footprint;
    const view = aim(telemetry, aspect);
    if (!view || !telemetry.centre) return footprint;

    // What now shows in the middle was this far the other way before the correction
    const ray = view.forward.map((v, i) => {
        return v - view.right[i] * Math.tan(correction.right) + view.up[i] * Math.tan(correction.down);
    });
    if (ray[2] >= 0) return footprint;

    const reach = view.drop / -ray[2];
    const [east, north] = offset(view.sensor, telemetry.centre);
    const perDegree = offset(telemetry.centre, [telemetry.centre[0] + 0.001, telemetry.centre[1] + 0.001])
        .map((metres) => metres * 1000);
    const move = [(ray[0] * reach - east) / perDegree[0], (ray[1] * reach - north) / perDegree[1]];
    const moved = (point: LngLat): LngLat => [point[0] + move[0], point[1] + move[1]];

    return {
        corners: footprint.corners.map(moved) as Quad,
        centre: moved(footprint.centre),
        sensor: footprint.sensor
    };
}
