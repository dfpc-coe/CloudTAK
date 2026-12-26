/**
 * The viewer's next tap on the map, for lining up a video when no marker is in it
 */
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { LngLat } from './klv.ts';

/** A press which moved further than this was a pan, not a tap */
const TAP_TOLERANCE = 6;

/**
 * Take taps on the map until the returned function is called. They are caught
 * before MapLibre sees them, so no marker opens and nothing else reacts
 */
export function takeMapTaps(map: MapLibreMap, tapped: (point: LngLat) => void): () => void {
    const container = map.getContainer();
    const canvas = map.getCanvasContainer();
    let pressed: { x: number; y: number } | undefined;

    const down = (event: PointerEvent) => {
        pressed = { x: event.clientX, y: event.clientY };
    };

    const click = (event: MouseEvent) => {
        // Controls sit beside the canvas and keep working
        if (!canvas.contains(event.target as Node)) return;
        event.stopPropagation();
        const from = pressed;
        pressed = undefined;
        // A tap on something which has just moved out of the way (the video window on a phone)
        // ends in a click on the map, without ever having pressed on it
        if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > TAP_TOLERANCE) return;
        const box = canvas.getBoundingClientRect();
        const at = map.unproject([event.clientX - box.left, event.clientY - box.top]).wrap();
        tapped([at.lng, at.lat]);
    };

    container.addEventListener('pointerdown', down, true);
    container.addEventListener('click', click, true);
    const cursor = map.getCanvas().style.cursor;
    map.getCanvas().style.cursor = 'crosshair';

    return () => {
        container.removeEventListener('pointerdown', down, true);
        container.removeEventListener('click', click, true);
        map.getCanvas().style.cursor = cursor;
    };
}

/** Metres a map pixel covers at zoom 0 on the equator, with 512 pixel tiles */
const METRES_PER_PIXEL = 78271.5;
/** Out further than this a spot is hard to find, in further than this the imagery runs out */
const TAP_ZOOMS = [15, 19];

/** The zoom at which `metres` of ground at `latitude` fill `pixels` of map, within reason for tapping */
export function tapZoom(metres: number, latitude: number, pixels: number): number {
    const zoom = Math.log2(METRES_PER_PIXEL * Math.cos(latitude * Math.PI / 180) * pixels / metres);
    return Math.min(Math.max(zoom, TAP_ZOOMS[0]), TAP_ZOOMS[1]);
}

type Box = { left: number; top: number; right: number; bottom: number };

/** Narrower than this, a strip beside the video window is no use for tapping */
const MIN_STRIP = 150;

/**
 * Where to put a point of interest so the video window does not cover it: the
 * middle of the largest clear strip left, right or below the window
 *
 * @returns `offset` from the middle of a map `width` by `height` in pixels, and
 * `room`, the shorter side of the strip, for choosing a zoom which fits
 */
export function clearSpot(window: Box, width: number, height: number): { offset: [number, number]; room: number } {
    const strips = [
        { left: 0, top: 0, right: window.left, bottom: height },
        { left: window.right, top: 0, right: width, bottom: height },
        { left: 0, top: window.bottom, right: width, bottom: height },
    ].filter((s) => s.right - s.left >= MIN_STRIP && s.bottom - s.top >= MIN_STRIP);

    const area = (s: Box) => (s.right - s.left) * (s.bottom - s.top);
    const best = strips.sort((a, b) => area(b) - area(a))[0];
    if (!best) return { offset: [0, 0], room: Math.min(width, height) };

    return {
        offset: [(best.left + best.right - width) / 2, (best.top + best.bottom - height) / 2],
        room: Math.min(best.right - best.left, best.bottom - best.top)
    };
}
