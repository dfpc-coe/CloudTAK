import { describe, expect, it } from 'vitest';
import { telemetryAt, type Sample } from '../components/util/video/telemetry-history.ts';

const history: Sample[] = [
    { at: 100, telemetry: { sensor: [174, -41], altitude: 500, heading: 359, platform: 'A' } },
    { at: 200, telemetry: { sensor: [174.002, -41.004], altitude: 600, heading: 1, platform: 'B' } },
];

describe('telemetryAt', () => {
    it('is part of the way between the packets either side of the time', () => {
        const at = telemetryAt(history, 125)!;

        expect(at.sensor![0]).toBeCloseTo(174.0005, 9);
        expect(at.sensor![1]).toBeCloseTo(-41.001, 9);
        expect(at.altitude).toBe(525);
        expect(at.platform).toBe('B');
    });

    it('takes an angle which wrapped round as it now is, rather than sweeping back through it', () => {
        expect(telemetryAt(history, 150)!.heading).toBe(1);
    });

    it('gives the nearest packet, as it is, outside the times it has', () => {
        expect(telemetryAt(history, 50)).toBe(history[0].telemetry);
        expect(telemetryAt(history, 250)).toBe(history[1].telemetry);
        expect(telemetryAt([], 250)).toBeUndefined();
    });
});
