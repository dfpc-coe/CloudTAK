import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, nextTick } from 'vue';

const images = new Map<string, { data: { width: number; height: number; data: Uint8Array }; pixelRatio?: number }>();
const resolve = vi.hoisted(() => vi.fn());
const styled = vi.hoisted(() => ({ loaded: true }));

vi.mock('../stores/map.ts', () => ({
    useMapStore: () => ({
        _map: {},
        map: { getImage: (id: string) => images.get(id), isStyleLoaded: () => styled.loaded },
        icons: { resolvable: (id: string) => id.startsWith('2525'), resolve }
    })
}));

import { useMarkerImages } from '../components/util/video/marker-images.ts';

function mapImage(size: number, pixelRatio = 1) {
    return { data: { width: size, height: size, data: new Uint8Array(size * size * 4) }, pixelRatio };
}

describe('useMarkerImages', () => {
    beforeEach(() => {
        images.clear();
        resolve.mockReset().mockResolvedValue(undefined);
        styled.loaded = true;
        vi.stubGlobal('ImageData', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: vi.fn() } as never);
        vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:icon');
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('sizes the map image as the map does, shrinking large ones', () => {
        images.set('small', mapImage(48, 2));
        images.set('large', mapImage(64));
        const image = useMarkerImages();

        expect(image('small')).toEqual({ href: 'data:icon', width: 24, height: 24 });
        expect(image('large')).toEqual({ href: 'data:icon', width: 32, height: 32 });
    });

    it('asks once for an image the map does not have yet, and shows it when it arrives', async () => {
        resolve.mockImplementation(async (id: string) => void images.set(id, mapImage(24)));
        const image = useMarkerImages();
        const symbol = computed(() => image('2525E:123'));

        expect(symbol.value).toBeUndefined();
        await nextTick();

        expect(symbol.value).toMatchObject({ href: 'data:icon' });
        expect(resolve).toHaveBeenCalledTimes(1);
    });

    it('leaves a built-in icon alone until the style has loaded', () => {
        styled.loaded = false;
        const image = useMarkerImages();
        image('a-f-G-U-C');
        expect(resolve).not.toHaveBeenCalled();

        styled.loaded = true;
        image('a-f-G-U-C');
        expect(resolve).toHaveBeenCalledWith('a-f-G-U-C');
    });

    it('draws an image again when the map replaces it', () => {
        images.set('set:icon.png', mapImage(16));
        const image = useMarkerImages();
        expect(image('set:icon.png')?.width).toBe(16);

        images.set('set:icon.png', mapImage(32));
        expect(image('set:icon.png')?.width).toBe(32);
    });
});
