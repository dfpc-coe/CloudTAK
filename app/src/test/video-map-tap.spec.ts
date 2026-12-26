import { describe, expect, it, vi } from 'vitest';
import { takeMapTaps, clearSpot, tapZoom } from '../components/util/video/map-tap.ts';

/** A map which turns pixels straight into degrees */
function fakeMap() {
    const container = document.createElement('div');
    const canvasContainer = document.createElement('div');
    const control = document.createElement('button');
    const canvas = document.createElement('canvas');
    canvasContainer.append(canvas);
    container.append(canvasContainer, control);
    document.body.append(container);
    const map = {
        getContainer: () => container,
        getCanvasContainer: () => canvasContainer,
        getCanvas: () => canvas,
        unproject: ([x, y]: [number, number]) => ({ wrap: () => ({ lng: x, lat: y }) }),
    };
    return { map: map as never, canvas, control };
}

function tap(element: Element, x: number, y: number, pressedAt = [x, y]): void {
    element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: pressedAt[0], clientY: pressedAt[1] }));
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
}

describe('takeMapTaps', () => {
    it('takes a tap before anything else on the map hears it, until stopped', () => {
        const { map, canvas } = fakeMap();
        const others = vi.fn();
        const tapped = vi.fn();
        canvas.addEventListener('click', others);

        const stop = takeMapTaps(map, tapped);
        tap(canvas, 30, 40);

        expect(tapped).toHaveBeenCalledWith([30, 40]);
        expect(others).not.toHaveBeenCalled();
        expect(canvas.style.cursor).toBe('crosshair');

        stop();
        tap(canvas, 30, 40);

        expect(tapped).toHaveBeenCalledTimes(1);
        expect(others).toHaveBeenCalledTimes(1);
        expect(canvas.style.cursor).toBe('');
    });

    it('ignores a click which did not start on the map', () => {
        const { map, canvas } = fakeMap();
        const tapped = vi.fn();

        const stop = takeMapTaps(map, tapped);
        canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 30, clientY: 40 }));

        expect(tapped).not.toHaveBeenCalled();
        stop();
    });

    it('does not take a pan for a tap, or a press on a control', () => {
        const { map, canvas, control } = fakeMap();
        const tapped = vi.fn();
        const pressed = vi.fn();
        control.addEventListener('click', pressed);

        const stop = takeMapTaps(map, tapped);
        tap(canvas, 130, 40, [30, 40]);
        tap(control, 5, 5);

        expect(tapped).not.toHaveBeenCalled();
        expect(pressed).toHaveBeenCalledTimes(1);
        stop();
    });
});

describe('clearSpot', () => {
    it('picks the strip under a window at the top of a phone', () => {
        expect(clearSpot({ left: 8, top: 8, right: 382, bottom: 310 }, 390, 844)).toEqual({ offset: [0, 155], room: 390 });
    });

    it('picks the side with more room beside a desktop window', () => {
        expect(clearSpot({ left: 20, top: 90, right: 710, bottom: 530 }, 1280, 760)).toEqual({ offset: [355, 0], room: 570 });
    });

    it('stays in the middle when the window leaves no room', () => {
        expect(clearSpot({ left: 0, top: 0, right: 390, bottom: 800 }, 390, 844)).toEqual({ offset: [0, 0], room: 390 });
    });
});

describe('tapZoom', () => {
    it('zooms so the ground the picture spans fills the map', () => {
        // 500 m across 400 px at the equator is 1.25 m a pixel
        expect(tapZoom(500, 0, 400)).toBeCloseTo(Math.log2(78271.5 / 1.25), 6);
    });

    it('stays where a spot can be both found and tapped', () => {
        expect(tapZoom(20, -41, 400)).toBe(19);
        expect(tapZoom(20000, -41, 400)).toBe(15);
    });
});
