export type LngLat = [number, number];

const EARTH_KM = 6371.0088;
const toRad = (deg: number): number => deg * Math.PI / 180;

// Great-circle distance in km between [lng, lat] pairs
export function haversineKm(a: LngLat, b: LngLat): number {
    const dLat = toRad(b[1] - a[1]);
    const dLng = toRad(b[0] - a[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

// Km from a point to the segment a-b, on a flat local plane (fine at the few km the tests use)
function segmentDistanceKm(p: LngLat, a: LngLat, b: LngLat): number {
    const kmPerLng = EARTH_KM * toRad(1) * Math.cos(toRad(p[1]));
    const kmPerLat = EARTH_KM * toRad(1);
    const ax = (a[0] - p[0]) * kmPerLng;
    const ay = (a[1] - p[1]) * kmPerLat;
    const dx = (b[0] - a[0]) * kmPerLng;
    const dy = (b[1] - a[1]) * kmPerLat;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    return Math.hypot(ax + t * dx, ay + t * dy);
}

export type Shape = { type: string; coordinates: unknown };

// Km from a point to a feature's geometry: the point itself, the line, or the polygon outline
export function distanceToGeometryKm(p: LngLat, geometry: Shape): number {
    if (geometry.type === 'Point') {
        return haversineKm(p, geometry.coordinates as LngLat);
    }

    const path = geometry.type === 'Polygon'
        ? (geometry.coordinates as LngLat[][])[0] ?? []
        : geometry.coordinates as LngLat[];
    let best = Infinity;
    for (let i = 1; i < path.length; i += 1) {
        best = Math.min(best, segmentDistanceKm(p, path[i - 1] as LngLat, path[i] as LngLat));
    }
    return best;
}

// Outer ring of a polygon feature geometry
export const outerRing = (geometry: Shape): LngLat[] =>
    (geometry.coordinates as LngLat[][])[0] ?? [];

// How far each vertex of a buffer outline sits from the source shape
export const bufferDistancesKm = (source: Shape, buffer: Shape): number[] =>
    outerRing(buffer).map((vertex) => distanceToGeometryKm(vertex, source));

// Empty high desert in Nevada: one spot per test, picked from the DT number in the title
export const emptySpot = (title: string): LngLat => {
    const n = Number(/^DT-(\d+)/.exec(title)?.[1]) % 25;
    return [-117.0, 39.4 + n * 0.02];
};
