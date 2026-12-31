import { describe, expect, it, vi } from 'vitest';
import { ref, shallowRef } from 'vue';
import { mount } from '@vue/test-utils';

vi.mock('../components/util/video/marker-images.ts', () => ({ useMarkerImages: () => () => undefined }));

import VideoMarkers from '../components/util/video/VideoMarkers.vue';
import type { useVideoMarkers } from '../components/util/video/use-video-markers.ts';

function pointer(type: string, pointerId: number, clientX: number): Event {
    return Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId, clientX, clientY: 50 });
}

describe('VideoMarkers', () => {
    it('follows the finger which started a drag, and not a second one', async () => {
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        const move = vi.fn();
        const markers = {
            points: shallowRef([]), ghosts: shallowRef([]), picked: shallowRef(), picking: ref(),
            aligning: ref(true), move, pickVideo: vi.fn()
        } as unknown as ReturnType<typeof useVideoMarkers>;

        const wrapper = mount(VideoMarkers, { props: { markers } });
        const svg = wrapper.find('svg').element;
        svg.setPointerCapture = vi.fn();
        svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;

        svg.dispatchEvent(pointer('pointerdown', 1, 100));
        svg.dispatchEvent(pointer('pointerdown', 2, 180));
        svg.dispatchEvent(pointer('pointermove', 2, 190));
        expect(move).not.toHaveBeenCalled();

        svg.dispatchEvent(pointer('pointermove', 1, 150));
        expect(move).toHaveBeenCalledExactlyOnceWith({ x: 0, y: 0 }, { x: 0.5, y: 0 });

        svg.dispatchEvent(pointer('pointerup', 2, 190));
        svg.dispatchEvent(pointer('pointermove', 1, 200));
        expect(move).toHaveBeenCalledTimes(2);

        wrapper.unmount();
        vi.unstubAllGlobals();
    });
});
