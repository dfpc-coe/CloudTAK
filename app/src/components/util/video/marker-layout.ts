/**
 * Where to draw the markers over a picture: icons for points in it, arrows on its
 * edge for those just outside, and callsigns where they do not run into each other
 */
import type { LngLat } from './klv.ts';

/** How the map draws a point: its icon image, or else a dot of `color` */
export type MarkerLook = {
    icon?: string;
    color?: string;
};

/** A map icon as a picture, sized in pixels */
export type MarkerImage = {
    href: string;
    width: number;
    height: number;
};

export type ViewedPoint = MarkerLook & {
    image?: MarkerImage;
    id: string;
    callsign: string;
    /** In half pictures from the middle: -1 to 1 is in the picture, x to the right, y down */
    x: number;
    y: number;
};

export type PlacedMarker = {
    id: string;
    callsign: string;
    /** Pixels from the top left of the picture: the point, or the arrow on the edge */
    x: number;
    y: number;
    /** Outside the picture: drawn on its edge, pointing this many degrees clockwise from right */
    pointing?: number;
    /** Where the icon or dot is drawn: on the point, or just inside the arrow */
    at: { x: number; y: number };
    image?: MarkerImage;
    color?: string;
    label?: { x: number; y: number; anchor: 'start' | 'end' };
};

/** A point the database found around what the camera sees, still to be placed in the picture */
export type SightedPoint = MarkerLook & {
    id: string;
    callsign: string;
    /** Folder of the marker, for feature visibility */
    path: string;
    /** Data Sync the marker belongs to, undefined for the rest of the map */
    mission?: string;
    point: LngLat;
};

/** How far outside the picture, in half pictures from the middle, a point still gets an arrow */
export const EDGE_REACH = 1.5;
/** How far out points are fetched, so that dragging brings in ones which were out of reach */
export const SEARCH_REACH = 3;
const MAX_INSIDE = 40;
const MAX_OUTSIDE = 8;
const EDGE_MARGIN = 10;
// Generous, as fonts differ and a gap looks better than an overlap
const CHARACTER_WIDTH = 9;
const LABEL_HEIGHT = 15;
const DOT_RADIUS = 7;
/** From the middle of an edge arrow to the near side of the icon beside it */
const ARROW_GAP = 10;

/** Icons are full size in a picture this wide, and shrink with a narrower one */
const FULL_SIZE_WIDTH = 720;
const MIN_ICON_SCALE = 0.6;

function sized(image: MarkerImage | undefined, pictureWidth: number): MarkerImage | undefined {
    if (!image) return;
    const scale = Math.min(1, Math.max(MIN_ICON_SCALE, pictureWidth / FULL_SIZE_WIDTH));
    return { href: image.href, width: image.width * scale, height: image.height * scale };
}

/** Half the width and height of what is drawn for a marker */
export function halfSize(image?: MarkerImage): [number, number] {
    return image ? [image.width / 2, image.height / 2] : [DOT_RADIUS - 1, DOT_RADIUS - 1];
}

type Box = [number, number, number, number];

const overlaps = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function layoutMarkers(points: ViewedPoint[], width: number, height: number): PlacedMarker[] {
    if (!width || !height) return [];

    const nearest = points
        .map((point) => ({ point, reach: Math.max(Math.abs(point.x), Math.abs(point.y)) }))
        .filter(({ reach }) => reach <= EDGE_REACH)
        .sort((a, b) => Math.hypot(a.point.x, a.point.y) - Math.hypot(b.point.x, b.point.y));

    const chosen = [
        ...nearest.filter(({ reach }) => reach <= 1).slice(0, MAX_INSIDE),
        ...nearest.filter(({ reach }) => reach > 1).slice(0, MAX_OUTSIDE),
    ];

    const placed = chosen.map(({ point, reach }) => {
        const outside = reach > 1;
        let x = (point.x + 1) / 2 * width;
        let y = (point.y + 1) / 2 * height;
        const image = sized(point.image, width);
        const marker: PlacedMarker = {
            id: point.id, callsign: point.callsign, x, y, at: { x, y }, image, color: point.color
        };

        if (outside) {
            x = Math.min(Math.max(x, EDGE_MARGIN), width - EDGE_MARGIN);
            y = Math.min(Math.max(y, EDGE_MARGIN), height - EDGE_MARGIN);
            marker.x = x;
            marker.y = y;
            const angle = Math.atan2(point.y * height, point.x * width);
            marker.pointing = angle * 180 / Math.PI;
            const [halfWidth, halfHeight] = halfSize(image);
            const inwards = ARROW_GAP + Math.max(halfWidth, halfHeight);
            marker.at = {
                x: Math.min(Math.max(x - Math.cos(angle) * inwards, halfWidth), width - halfWidth),
                y: Math.min(Math.max(y - Math.sin(angle) * inwards, halfHeight), height - halfHeight)
            };
        }

        return marker;
    });

    // No callsign may cover a marker, its own or another's
    const taken: Box[] = placed.flatMap(({ x, y, at, image }) => {
        const [halfWidth, halfHeight] = halfSize(image);
        const drawn: Box = [at.x - halfWidth - 1, at.y - halfHeight - 1, at.x + halfWidth + 1, at.y + halfHeight + 1];
        const arrow: Box = [x - DOT_RADIUS, y - DOT_RADIUS, x + DOT_RADIUS, y + DOT_RADIUS];
        return at.x === x && at.y === y ? [drawn] : [drawn, arrow];
    });

    for (const marker of placed) {
        const { x, y } = marker.at;

        // To the right of the marker, or to its left where that would leave the picture
        const length = marker.callsign.length * CHARACTER_WIDTH;
        const gap = halfSize(marker.image)[0] + 3;
        let anchor: 'start' | 'end' = x + gap + length > width ? 'end' : 'start';
        let textX = anchor === 'start' ? x + gap : x - gap;
        let left = anchor === 'start' ? textX : textX - length;
        // Too long for either side: from as far left as shows its start
        if (left < 0) {
            anchor = 'start';
            left = textX = Math.max(0, width - length);
        }

        // Above the marker, or below or higher up where that is taken
        for (const textY of [y - 6, y + 18, y - 22]) {
            const box: Box = [left, textY - 12, left + length, textY - 12 + LABEL_HEIGHT];
            if (box[1] < 0 || box[3] > height || taken.some((other) => overlaps(box, other))) continue;
            taken.push(box);
            marker.label = { x: textX, y: textY, anchor };
            break;
        }
    }

    return placed;
}
