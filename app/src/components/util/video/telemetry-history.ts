/**
 * The telemetry as it was when a video frame arrived, so that markers can move
 * with the picture rather than with the telemetry, which travels apart from it
 */
import type { Telemetry } from './klv.ts';

export type Sample = {
    /** When the packet arrived, on the clock of `performance.now()` */
    at: number;
    telemetry: Telemetry;
};

/** A value part of the way from one packet to the next. Anything which is not a number is the next one's */
function mix(from: unknown, to: unknown, share: number): unknown {
    if (typeof from === 'number' && typeof to === 'number') {
        // More than half a circle apart is an angle which wrapped round, not one to sweep through
        return Math.abs(to - from) > 180 ? to : from + (to - from) * share;
    }
    if (Array.isArray(from) && Array.isArray(to)) return to.map((value, i) => mix(from[i], value, share));
    return to;
}

/**
 * @param history   in order of arrival
 * @returns between the two packets either side of `time`, else the nearest one as it is
 */
export function telemetryAt(history: Sample[], time: number): Telemetry | undefined {
    const next = history.findIndex((sample) => sample.at >= time);
    if (next === -1) return history.at(-1)?.telemetry;
    if (next === 0) return history[0].telemetry;

    const from = history[next - 1];
    const to = history[next];
    const share = (time - from.at) / (to.at - from.at);

    return Object.fromEntries(Object.entries(to.telemetry).map(([key, value]) => {
        return [key, mix(from.telemetry[key as keyof Telemetry], value, share)];
    })) as Telemetry;
}
