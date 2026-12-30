import type CoT from '@tak-ps/node-cot';

/**
 * Write a position's accuracy, in metres, to `<point ce>`. CoTParser.from_geojson() ignores
 * `properties.ce` and always writes 9999999, CoT's "unknown". Anything that is not an accuracy,
 * including 0, leaves it unknown
 */
export function setCircularError(cot: CoT, ce: unknown): void {
    if (typeof ce === 'number' && ce > 0 && ce < 9_999_999) {
        cot.raw.event.point._attributes.ce = ce;
    }
}
