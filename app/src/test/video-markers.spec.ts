import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';

const inView = vi.hoisted(() => vi.fn());
vi.mock('../stores/map.ts', () => ({ useMapStore: () => ({ worker: { db: { inView } } }) }));
vi.mock('../base/overlay.ts', () => ({ default: { loaded: [{ id: -1, mode: 'internal', visible: true }] } }));
vi.mock('../stores/modules/feature-visibility.ts', () => ({
    GENERAL_SOURCE_ID: '-1',
    FeatureVisibility: { isFeatureHidden: (id: string) => id === 'hidden', isPathHidden: () => false },
}));

import { useVideoMarkers } from '../components/util/video/use-video-markers.ts';
import type { Telemetry } from '../components/util/video/klv.ts';

/** Looking north and down at 41 S 174 E */
const TELEMETRY: Telemetry = {
    sensor: [174, -41.01],
    centre: [174, -41],
    altitude: 500,
    centreElevation: 0,
    hfov: 30,
    vfov: 17,
};

const MIDDLE = { x: 0, y: 0 };
const ASIDE = { x: 0.5, y: 0.25 };

function start() {
    let markers!: ReturnType<typeof useVideoMarkers>;
    const wrapper = mount(defineComponent({
        setup() {
            markers = useVideoMarkers(() => undefined);
            return () => null;
        }
    }));
    return { markers, wrapper };
}

async function showing() {
    const started = start();
    started.markers.onTelemetry(TELEMETRY);
    started.markers.setShown(true);
    await flushPromises();
    return started;
}

beforeEach(() => {
    vi.useRealTimers();
    inView.mockReset();
    inView.mockResolvedValue([
        { id: 'post', callsign: 'Post', path: '/', point: [174, -41] },
        { id: 'hidden', callsign: 'Hidden', path: '/', point: [174, -41] },
    ]);
});

describe('useVideoMarkers', () => {
    it('places the markers which are not hidden, once shown', async () => {
        const { markers, wrapper } = await showing();

        expect(markers.points.value.map((p) => p.id)).toEqual(['post']);
        expect(markers.points.value[0].x).toBeCloseTo(0, 6);
        wrapper.unmount();
    });

    it('moves the markers while aligning, and puts them back on cancel', async () => {
        const { markers, wrapper } = await showing();

        markers.align();
        markers.move(MIDDLE, ASIDE);

        expect(markers.points.value[0].x).toBeCloseTo(0.5, 6);
        expect(markers.points.value[0].y).toBeCloseTo(0.25, 6);
        expect(markers.ghosts.value[0].x).toBeCloseTo(0, 6);

        markers.cancel();

        expect(markers.points.value[0].x).toBeCloseTo(0, 6);
        expect(markers.alignedAt.value).toBeUndefined();
        expect(markers.ghosts.value).toEqual([]);
        wrapper.unmount();
    });

    it('keeps the alignment on done, for later telemetry too, until reset', async () => {
        const { markers, wrapper } = await showing();

        markers.align();
        markers.move(MIDDLE, ASIDE);
        markers.done();
        markers.onTelemetry({ ...TELEMETRY });
        await flushPromises();

        expect(markers.alignedAt.value).toBeDefined();
        expect(markers.points.value[0].x).toBeCloseTo(0.5, 6);

        markers.reset();

        expect(markers.points.value[0].x).toBeCloseTo(0, 6);
        expect(markers.alignedAt.value).toBeUndefined();
        wrapper.unmount();
    });

    it('says nothing was aligned when done without a drag', async () => {
        const { markers, wrapper } = await showing();

        markers.align();
        markers.done();

        expect(markers.alignedAt.value).toBeUndefined();
        wrapper.unmount();
    });

    it('lines up against the frame held still while the camera carries on', async () => {
        const { markers, wrapper } = await showing();

        markers.align();
        markers.onTelemetry({ ...TELEMETRY, centre: [174.001, -41] });
        await flushPromises();

        expect(markers.points.value[0].x).toBeCloseTo(0, 6);

        markers.done();

        expect(markers.points.value[0].x).toBeLessThan(-0.01);
        wrapper.unmount();
    });

    it('can finish aligning after the feed has gone quiet', async () => {
        vi.useFakeTimers();
        const { markers, wrapper } = start();
        markers.onTelemetry(TELEMETRY);
        markers.setShown(true);
        await vi.advanceTimersByTimeAsync(0);
        markers.align();

        await vi.advanceTimersByTimeAsync(11000);

        expect(markers.available.value).toBe(false);
        expect(markers.points.value).toHaveLength(1);

        markers.done();

        expect(markers.points.value).toEqual([]);
        wrapper.unmount();
    });

    it('drops an alignment in progress when the markers are hidden', async () => {
        const { markers, wrapper } = await showing();

        markers.align();
        markers.move(MIDDLE, ASIDE);
        markers.setShown(false);

        expect(markers.aligning.value).toBe(false);
        expect(markers.alignedAt.value).toBeUndefined();
        wrapper.unmount();
    });
});
