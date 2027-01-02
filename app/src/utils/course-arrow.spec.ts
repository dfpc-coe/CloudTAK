import { afterEach, describe, expect, it, vi } from 'vitest';
import { flatCourseArrow, FLAT_COURSE_HEIGHT, FLAT_COURSE_PIXEL_RATIO, FLAT_COURSE_WIDTH } from './course-arrow.ts';
describe('flatCourseArrow', () => {
    afterEach(() => vi.restoreAllMocks());
    it('draws a white arrow with a black outline at the registered pixel ratio', () => {
        const calls: string[] = [];
        const ctx = {
            scale: (x: number) => calls.push(`scale ${x}`),
            beginPath: () => calls.push('begin'),
            moveTo: () => calls.push('move'),
            lineTo: () => calls.push('line'),
            closePath: () => calls.push('close'),
            stroke: () => calls.push(`stroke ${ctx.strokeStyle}`),
            fill: () => calls.push(`fill ${ctx.fillStyle}`),
            getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h }),
            strokeStyle: '',
            fillStyle: '',
            lineJoin: '',
            lineWidth: 0,
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
        const image = flatCourseArrow();
        expect(image.width).toBe(FLAT_COURSE_WIDTH * FLAT_COURSE_PIXEL_RATIO);
        expect(image.height).toBe(FLAT_COURSE_HEIGHT * FLAT_COURSE_PIXEL_RATIO);
        expect(calls).toEqual([`scale ${FLAT_COURSE_PIXEL_RATIO}`, 'begin', 'move', 'line', 'line', 'close', 'stroke #000000', 'fill #ffffff']);
    });
    it('fails clearly when there is no canvas', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        expect(() => flatCourseArrow()).toThrow('Canvas 2D context unavailable');
    });
});
