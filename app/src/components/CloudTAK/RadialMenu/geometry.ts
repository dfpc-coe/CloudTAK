/**
 * Angles are degrees clockwise from straight up, distances are px from the centre of the menu
 */

export const RING = { inner: 34, outer: 112 };
export const ARC = { inner: 118, outer: 170 };

const GAP = 5;
const CORNER = 7;
const ARC_STEP = 38;

export interface Sector {
    start: number;
    end: number;
    inner: number;
    outer: number;
}

export interface Bounds {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export interface Point {
    x: number;
    y: number;
}

const rad = (deg: number) => deg * Math.PI / 180;
const deg = (rad: number) => rad * 180 / Math.PI;

export function polar(angle: number, radius: number): Point {
    return {
        x: Math.sin(rad(angle)) * radius,
        y: -Math.cos(rad(angle)) * radius
    };
}

export function sectorMiddle(sector: Sector): number {
    return (sector.start + sector.end) / 2;
}

export function sectorCenter(sector: Sector): Point {
    if (sector.end - sector.start >= 360) return polar(0, (sector.inner + sector.outer) / 2);
    return polar(sectorMiddle(sector), (sector.inner + sector.outer) / 2);
}

/** Split the ring evenly, clockwise from the left, or top and bottom for a pair */
export function ringSectors(count: number): Sector[] {
    const step = 360 / count;
    const first = count > 2 ? 270 : 0;

    return Array.from({ length: count }, (_, i) => {
        const middle = (first + i * step) % 360;
        return { ...RING, start: middle - step / 2, end: middle + step / 2 };
    });
}

/** Sectors fanned out beside a ring sector, ordered to read top to bottom or left to right */
export function arcSectors(parent: Sector, count: number): Sector[] {
    const middle = parent.end - parent.start >= 360 ? 0 : sectorMiddle(parent);
    const first = middle - count * ARC_STEP / 2;

    const sectors = Array.from({ length: count }, (_, i) => ({
        ...ARC,
        start: first + i * ARC_STEP,
        end: first + (i + 1) * ARC_STEP
    }));

    return middle >= 180 ? sectors.reverse() : sectors;
}

/** SVG path of a sector with rounded corners and a constant width gap to its neighbours */
export function sectorPath(sector: Sector): string {
    const { start, end, inner, outer } = sector;

    if (end - start >= 360) {
        return [inner, outer].map((r) => {
            return `M0 ${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 ${-r}Z`;
        }).join('');
    }

    const side = GAP / 2;
    const offset = side + CORNER;

    const outerAngle = deg(Math.asin(offset / (outer - CORNER)));
    const innerAngle = deg(Math.asin(offset / (inner + CORNER)));
    const outerAlong = Math.sqrt((outer - CORNER) ** 2 - offset ** 2);
    const innerAlong = Math.sqrt((inner + CORNER) ** 2 - offset ** 2);

    const edge = (angle: number, along: number, shift: number): string => {
        const a = polar(angle, along);
        const b = polar(angle + 90, shift);
        return format({ x: a.x + b.x, y: a.y + b.y });
    };

    const large = end - start - 2 * outerAngle > 180 ? 1 : 0;
    const corner = `A${CORNER} ${CORNER} 0 0 1 `;

    return [
        `M${edge(start, outerAlong, side)}`,
        `${corner}${format(polar(start + outerAngle, outer))}`,
        `A${outer} ${outer} 0 ${large} 1 ${format(polar(end - outerAngle, outer))}`,
        `${corner}${edge(end, outerAlong, -side)}`,
        `L${edge(end, innerAlong, -side)}`,
        `${corner}${format(polar(end - innerAngle, inner))}`,
        `A${inner} ${inner} 0 ${large} 0 ${format(polar(start + innerAngle, inner))}`,
        `${corner}${edge(start, innerAlong, side)}`,
        'Z'
    ].join('');
}

export function sectorBounds(sectors: Sector[]): Bounds {
    const points = sectors.flatMap(({ start, end, inner, outer }) => {
        const steps = Math.ceil((end - start) / 5);
        return Array.from({ length: steps + 1 }, (_, i) => start + (end - start) * i / steps)
            .flatMap((angle) => [polar(angle, inner), polar(angle, outer)]);
    });

    return {
        left: Math.min(...points.map((p) => p.x)),
        top: Math.min(...points.map((p) => p.y)),
        right: Math.max(...points.map((p) => p.x)),
        bottom: Math.max(...points.map((p) => p.y))
    };
}

/** Offset that brings the menu inside of the map, or none if its anchor is itself off screen */
export function fitOffset(
    bounds: Bounds,
    anchor: Point,
    size: { width: number; height: number },
    margin = 8
): Point {
    if (anchor.x < 0 || anchor.y < 0 || anchor.x > size.width || anchor.y > size.height) {
        return { x: 0, y: 0 };
    }

    const fit = (low: number, high: number, max: number): number => {
        const before = margin - low;
        const after = max - margin - high;
        if (before > after) return (before + after) / 2;
        return Math.min(Math.max(0, before), after);
    };

    return {
        x: fit(anchor.x + bounds.left, anchor.x + bounds.right, size.width),
        y: fit(anchor.y + bounds.top, anchor.y + bounds.bottom, size.height)
    };
}

function format(point: Point): string {
    return `${+point.x.toFixed(3)} ${+point.y.toFixed(3)}`;
}
