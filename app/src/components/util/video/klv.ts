/**
 * The parts of MISB ST 0601 ("UAS Datalink Local Set") KLV needed to draw a
 * video on the map: where the camera is and what ground the picture covers
 */

/** [longitude, latitude] */
export type LngLat = [number, number];

/** Picture corners: top left, top right, bottom right, bottom left */
export type Quad = [LngLat, LngLat, LngLat, LngLat];

export type Telemetry = {
    platform?: string;
    heading?: number;
    sensor?: LngLat;
    /** Metres above mean sea level */
    altitude?: number;
    centre?: LngLat;
    centreElevation?: number;
    hfov?: number;
    vfov?: number;
    relativeAzimuth?: number;
    /** Metres from the camera to `centre` */
    slantRange?: number;
    corners?: Quad;
};

export type Footprint = {
    corners: Quad;
    centre: LngLat;
    sensor?: LngLat;
};

const KEY = [0x06, 0x0e, 0x2b, 0x34, 0x02, 0x0b, 0x01, 0x01, 0x0e, 0x01, 0x03, 0x01, 0x01, 0x00, 0x00, 0x00];

/**
 * TAK ICU sends four corners, but they are a fixed rectangle 100 to 200 m ahead
 * of the phone which does not follow the camera's tilt
 */
export const PLACEHOLDER_PLATFORMS = new Set(['ANDROID-TAK-ICU']);

const METRES_PER_DEGREE_LAT = 110950;
/** At the equator */
const METRES_PER_DEGREE_LON = 111320;
const MAX_FOOTPRINT_METRES = 30000;

function berLength(data: Uint8Array, at: number): [number, number] {
    if (data[at] < 0x80) return [data[at], at + 1];
    const bytes = data[at] & 0x7f;
    let length = 0;
    for (let i = 1; i <= bytes; i++) length = length * 256 + data[at + i];
    return [length, at + 1 + bytes];
}

function unsigned(value: Uint8Array): number {
    return value.reduce((total, byte) => total * 256 + byte, 0);
}

/** A two's complement value spread over +/- `range`, the most negative number meaning "no value" */
function signed(value: Uint8Array | undefined, range: number): number | undefined {
    if (!value?.length) return;
    const half = 2 ** (8 * value.length - 1);
    let number = unsigned(value);
    if (number >= half) number -= half * 2;
    if (number === -half) return;
    return number * range / (half - 1);
}

/** An unsigned value spread from `low` to `high` */
function scaled(value: Uint8Array | undefined, low: number, high: number): number | undefined {
    if (!value?.length) return;
    return low + unsigned(value) * (high - low) / (2 ** (8 * value.length) - 1);
}

function position(lat: number | undefined, lon: number | undefined): LngLat | undefined {
    if (lat === undefined || lon === undefined) return;
    if (Math.abs(lat) >= 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return;
    return [lon, lat];
}

/** `lon`, moved by whole turns to within 180° of `reference` */
function nearLongitude(lon: number, reference: number): number {
    if (Math.abs(lon - reference) <= 180) return lon;
    return reference + ((lon - reference + 540) % 360) - 180;
}

function quad(points: (LngLat | undefined)[]): Quad | undefined {
    if (points.some((point) => !point)) return;
    return points as Quad;
}

/** Items of the first intact local set in `data`, keyed by tag */
function localSet(data: Uint8Array): Map<number, Uint8Array> | undefined {
    const start = data.findIndex((_, i) => KEY.every((byte, k) => data[i + k] === byte));
    if (start < 0) return;

    const [length, body] = berLength(data, start + KEY.length);
    const end = body + length;
    if (end > data.length) return;

    // Every set ends with tag 1, a 16 bit running sum of the bytes before its value.
    // A damaged length can hide items, so it is looked for where it has to be
    if (data[end - 4] !== 1 || data[end - 3] !== 2) return;
    let sum = 0;
    for (let i = start; i < end - 2; i++) {
        sum = (sum + (data[i] << (8 * ((i - start + 1) % 2)))) & 0xffff;
    }
    if (sum !== unsigned(data.subarray(end - 2, end))) return;

    const items = new Map<number, Uint8Array>();
    let at = body;
    while (at < end) {
        let tag = 0;
        do {
            tag = tag * 128 + (data[at] & 0x7f);
        } while (data[at++] & 0x80 && at < end);

        const [size, value] = berLength(data, at);
        if (value + size > end) return;
        items.set(tag, data.subarray(value, value + size));
        at = value + size;
    }

    return items;
}

export function parseTelemetry(data: Uint8Array): Telemetry | undefined {
    const items = localSet(data);
    if (!items) return;

    const at = (lat: number, lon: number) => position(signed(items.get(lat), 90), signed(items.get(lon), 180));
    const centre = at(23, 24);

    // Full corners (82-89) are more precise than offsets from the centre (26-33)
    let corners = quad([at(82, 83), at(84, 85), at(86, 87), at(88, 89)]);
    if (!corners && centre) {
        corners = quad([26, 28, 30, 32].map((tag) => {
            const lat = signed(items.get(tag), 0.075);
            const lon = signed(items.get(tag + 1), 0.075);
            if (lat === undefined || lon === undefined) return;
            return [centre[0] + lon, centre[1] + lat] as LngLat;
        }));
    }

    const platform = items.get(10);

    return {
        platform: platform ? new TextDecoder().decode(platform) : undefined,
        heading: scaled(items.get(5), 0, 360),
        sensor: at(13, 14),
        altitude: scaled(items.get(15), -900, 19000),
        hfov: scaled(items.get(16), 0, 180),
        vfov: scaled(items.get(17), 0, 180),
        relativeAzimuth: scaled(items.get(18), 0, 360),
        slantRange: scaled(items.get(21), 0, 5000000),
        centre,
        centreElevation: scaled(items.get(25), -900, 19000),
        corners
    };
}

/**
 * Corners worked out from the camera position, the point it looks at and its
 * field of view, for feeds which do not send them. Assumes flat ground at the
 * height of that point and a level horizon in the picture, as a stabilised
 * gimbal keeps it
 */
function projectCorners(telemetry: Telemetry, aspect: number): Quad | undefined {
    const { sensor, centre, altitude, hfov } = telemetry;
    if (!sensor || !centre || altitude === undefined || !hfov) return;

    const height = altitude - (telemetry.centreElevation ?? 0);
    if (height <= 1) return;

    const perLon = METRES_PER_DEGREE_LON * Math.cos(centre[1] * Math.PI / 180);
    // Metres east, north and up of the centre
    const camera = [(sensor[0] - centre[0]) * perLon, (sensor[1] - centre[1]) * METRES_PER_DEGREE_LAT, height];
    const distance = Math.hypot(...camera);
    const forward = camera.map((v) => -v / distance);

    // Looking straight down there is no horizon to take "right" from, so use the camera's bearing
    let right = [forward[1], -forward[0], 0];
    if (Math.hypot(...right) < 0.02) {
        const bearing = ((telemetry.heading ?? 0) + (telemetry.relativeAzimuth ?? 0)) * Math.PI / 180;
        right = [Math.cos(bearing), -Math.sin(bearing), 0];
    }
    const length = Math.hypot(...right);
    right = right.map((v) => v / length);

    const up = [
        right[1] * forward[2] - right[2] * forward[1],
        right[2] * forward[0] - right[0] * forward[2],
        right[0] * forward[1] - right[1] * forward[0]
    ];

    const across = Math.tan(hfov / 2 * Math.PI / 180);
    const down = telemetry.vfov ? Math.tan(telemetry.vfov / 2 * Math.PI / 180) : across / aspect;

    return quad([[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => {
        const ray = forward.map((v, i) => v + right[i] * across * x + up[i] * down * y);
        // At or above the horizon the picture never meets the ground
        if (ray[2] >= 0) return;

        const reach = -camera[2] / ray[2];
        const east = camera[0] + ray[0] * reach;
        const north = camera[1] + ray[1] * reach;
        if (Math.hypot(east, north) > MAX_FOOTPRINT_METRES) return;

        return [centre[0] + east / perLon, centre[1] + north / METRES_PER_DEGREE_LAT] as LngLat;
    }));
}

/**
 * The ground covered by the picture, or undefined if the feed does not say
 * @param aspect width / height of the video, used when the feed has no vertical field of view
 */
export function footprint(telemetry: Telemetry, aspect = 16 / 9): Footprint | undefined {
    if (telemetry.platform && PLACEHOLDER_PLATFORMS.has(telemetry.platform)) return;

    const raw = telemetry.corners ?? projectCorners(telemetry, aspect);
    if (!raw) return;

    // Longitudes are kept next to each other, so a picture across 180° is not drawn around the world
    const reference = telemetry.centre?.[0] ?? raw[0][0];
    const corners = raw.map((c) => [nearLongitude(c[0], reference), c[1]]) as Quad;

    const centre = telemetry.centre ?? [
        corners.reduce((sum, c) => sum + c[0], 0) / 4,
        corners.reduce((sum, c) => sum + c[1], 0) / 4
    ];

    // Corners sent by the feed are not to be trusted any further than the computed ones
    const perLon = METRES_PER_DEGREE_LON * Math.cos(centre[1] * Math.PI / 180);
    const tooFar = corners.some((c) => {
        return Math.hypot((c[0] - centre[0]) * perLon, (c[1] - centre[1]) * METRES_PER_DEGREE_LAT) > MAX_FOOTPRINT_METRES;
    });
    if (tooFar) return;

    const sensor = telemetry.sensor
        ? [nearLongitude(telemetry.sensor[0], reference), telemetry.sensor[1]] as LngLat
        : undefined;

    return { corners, centre, sensor };
}
