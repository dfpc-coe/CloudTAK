/**
 * The map's images of point icons, as pictures which can be put over a video
 */
import { ref } from 'vue';
import { useMapStore } from '../../../stores/map.ts';
import type { MarkerImage } from './marker-layout.ts';

/** Larger icons are shrunk, so they do not hide much of the picture */
const MAX_SIZE = 32;

type MapImage = { data: { width: number; height: number; data: Uint8Array | Uint8ClampedArray }; pixelRatio?: number };

function draw({ data, pixelRatio = 1 }: MapImage): MarkerImage | undefined {
    const canvas = document.createElement('canvas');
    canvas.width = data.width;
    canvas.height = data.height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.putImageData(new ImageData(new Uint8ClampedArray(data.data), data.width, data.height), 0, 0);

    const width = data.width / pixelRatio;
    const height = data.height / pixelRatio;
    const scale = Math.min(1, MAX_SIZE / Math.max(width, height));
    return { href: canvas.toDataURL(), width: width * scale, height: height * scale };
}

/**
 * @returns a lookup by map image id, undefined while the map does not have the
 * image. A computed which uses it runs again when an image asked for arrives
 */
export function useMarkerImages(): (id: string) => MarkerImage | undefined {
    const mapStore = useMapStore();

    const arrived = ref(0);
    const asked = new Set<string>();
    // An icon still downloading is a placeholder image, replaced by another object
    const drawn = new WeakMap<MapImage, MarkerImage | undefined>();

    function request(id: string): void {
        // Until the style has loaded, a built-in icon may simply not be there yet
        if (asked.has(id) || (!mapStore.icons.resolvable(id) && !mapStore.map.isStyleLoaded())) return;
        asked.add(id);
        void mapStore.icons.resolve(id).then(() => arrived.value++);
    }

    return (id: string) => {
        void arrived.value;
        if (!mapStore._map) return;
        const image = mapStore.map.getImage(id) as MapImage | undefined;
        if (!image) {
            request(id);
            return;
        }
        if (!drawn.has(image)) drawn.set(image, draw(image));
        return drawn.get(image);
    };
}
