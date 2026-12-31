import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent, h } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
vi.mock('vue-router', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push }) }));

const map = {
    isZooming: vi.fn(() => false),
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
};

vi.mock('../stores/map.ts', () => ({ useMapStore: () => ({ map }) }));
vi.mock('../base/overlay.ts', () => ({ default: { loaded: [] } }));
vi.mock('../std.ts', () => ({ server: {}, std: vi.fn(), stdurl: vi.fn() }));
vi.mock('../lib/video-wall.ts', () => ({ notifyVideoWall: vi.fn() }));
vi.mock('../lib/video-map.ts', () => ({
    default: class {
        footprint = { centre: [174.78, -41.29], corners: [[174.77, -41.28], [174.79, -41.28], [174.79, -41.3], [174.77, -41.3]] };
        projecting = undefined;
        update = vi.fn();
        project = vi.fn();
        unproject = vi.fn();
        setOpacity = vi.fn();
        remove = vi.fn();
    },
}));
vi.mock('../components/util/video/klv.ts', async (original) => ({
    ...(await original<object>()),
    footprint: () => ({ centre: [174.78, -41.29], corners: [] }),
}));
vi.mock('../components/CloudTAK/util/FloatingPane.vue', () => ({
    default: { name: 'FloatingPane', template: '<div><slot name="actions" /><slot /></div>' },
}));
vi.mock('../components/util/VideoPlayer.vue', () => ({
    default: defineComponent({
        name: 'VideoPlayer',
        emits: ['telemetry', 'metadata', 'protocol'],
        setup(_props, { expose }) {
            expose({ videoElement: () => document.createElement('video') });
            return () => h('div');
        },
    }),
}));

import FloatingVideo from '../components/CloudTAK/util/FloatingVideo.vue';
import VideoPlayer from '../components/util/VideoPlayer.vue';
import { useFloatStore } from '../stores/float.ts';
import { useAppStore } from '../stores/app.ts';

async function onMap() {
    const floats = useFloatStore();
    floats.panes.set('video', { config: { url: 'https://example.invalid/live' } } as never);

    const wrapper = mount(FloatingVideo, { props: { uid: 'video' } });
    const arrive = async () => {
        wrapper.findComponent(VideoPlayer).vm.$emit('telemetry', {});
        await flushPromises();
    };
    /** Long enough for the next telemetry to be taken at once */
    const wait = () => vi.advanceTimersByTimeAsync(250);

    await arrive();
    floats.videoOnMap = 'video';
    await flushPromises();
    await wait();

    return { wrapper, arrive, wait };
}

describe('following a video on the map', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        map.isZooming.mockReturnValue(false);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('keeps the camera\'s view centred', async () => {
        const { wrapper, arrive } = await onMap();

        await arrive();

        expect(map.easeTo).toHaveBeenCalledWith({ center: [174.78, -41.29], duration: 500 });
        wrapper.unmount();
    });

    it('moves the map once for telemetry arriving in a burst, to where the last of it says', async () => {
        const { wrapper, arrive, wait } = await onMap();

        await arrive();
        await arrive();
        await arrive();
        expect(map.easeTo).toHaveBeenCalledOnce();

        await wait();
        expect(map.easeTo).toHaveBeenCalledTimes(2);
        wrapper.unmount();
    });

    it('does not cut a zoom short, such as the one which frames the video', async () => {
        const { wrapper, arrive, wait } = await onMap();
        expect(map.fitBounds).toHaveBeenCalled();
        map.isZooming.mockReturnValue(true);

        await arrive();
        expect(map.easeTo).not.toHaveBeenCalled();

        await wait();
        map.isZooming.mockReturnValue(false);
        await arrive();
        expect(map.easeTo).toHaveBeenCalledOnce();
        wrapper.unmount();
    });
});

describe('showing a video on the map', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        vi.clearAllMocks();
    });

    async function show(mobile: boolean) {
        useAppStore().isMobileDetected = mobile;
        const floats = useFloatStore();
        floats.panes.set('video', { config: { url: 'https://example.invalid/live' } } as never);
        const wrapper = mount(FloatingVideo, {
            props: { uid: 'video' },
            global: {
                stubs: { TablerIconButton: { props: ['title'], template: '<button :title="title"><slot /></button>' } }
            }
        });
        wrapper.findComponent(VideoPlayer).vm.$emit('telemetry', {});
        await flushPromises();
        await wrapper.find('[title="Show on map"]').trigger('click');
        expect(floats.videoOnMap).toBe('video');
        wrapper.unmount();
    }

    it('leaves the menu which would hide the map on a phone', async () => {
        await show(true);
        expect(push).toHaveBeenCalledWith('/');
    });

    it('keeps the menu beside the map on a desktop', async () => {
        await show(false);
        expect(push).not.toHaveBeenCalled();
    });
});
