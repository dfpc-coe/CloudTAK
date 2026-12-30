import { describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import VideoMapOverlay from '../lib/video-map.ts';
import type { Footprint } from '../components/util/video/klv.ts';

const at = (lon: number): Footprint => ({
    corners: [[lon, 0.2], [lon + 0.1, 0.2], [lon + 0.1, 0.1], [lon, 0.1]],
    centre: [lon + 0.05, 0.15],
    sensor: [lon, 0]
});

/** Just enough of a map to see what was drawn, and in which order */
function fakeMap() {
    const sources = new Map<string, { spec: Record<string, unknown>, setData: ReturnType<typeof vi.fn>, setCoordinates: ReturnType<typeof vi.fn>, play: ReturnType<typeof vi.fn>, pause: ReturnType<typeof vi.fn> }>();
    const layers: string[] = ['basemap', 'markers'];
    const paint = vi.fn();
    const moved = vi.fn();
    const insert = (id: string, before?: string) => layers.splice(before ? layers.indexOf(before) : layers.length, 0, id);
    const images = new Set<string>();
    /** The image of each layer which draws one */
    const icons = new Map<string, unknown>();

    const map = {
        addSource: (id: string, spec: Record<string, unknown>) => {
            sources.set(id, { spec, setData: vi.fn(), setCoordinates: vi.fn(), play: vi.fn(), pause: vi.fn() });
        },
        getSource: (id: string) => sources.get(id),
        removeSource: (id: string) => sources.delete(id),
        addLayer: (layer: { id: string, layout?: Record<string, unknown> }, before?: string) => {
            icons.set(layer.id, layer.layout?.['icon-image']);
            insert(layer.id, before);
        },
        hasImage: (id: string) => images.has(id),
        addImage: (id: string) => images.add(id),
        getLayoutProperty: (id: string) => icons.get(id),
        setLayoutProperty: (id: string, _name: string, value: unknown) => icons.set(id, value),
        getLayer: (id: string) => layers.includes(id) ? id : undefined,
        removeLayer: (id: string) => layers.splice(layers.indexOf(id), 1),
        getLayersOrder: () => [...layers],
        moveLayer: (id: string, before?: string) => {
            moved(id);
            layers.splice(layers.indexOf(id), 1);
            insert(id, before);
        },
        setPaintProperty: paint
    };

    return { map: map as unknown as MapLibreMap, sources, layers, paint, moved, images, icons };
}

const video = () => {
    const element = document.createElement('video');
    Object.defineProperties(element, { videoWidth: { value: 3840 }, videoHeight: { value: 2160 } });
    return element;
};

describe('VideoMapOverlay', () => {
    it('draws the outline, camera and line of sight below the markers', () => {
        const { map, sources, layers } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers');

        overlay.update(at(1));

        expect(layers).toEqual([
            'basemap',
            'video-map-a-outline', 'video-map-a-ray', 'video-map-a-centre', 'video-map-a-sensor',
            'markers'
        ]);
        expect(sources.has('video-map-a-picture')).toBe(false);
    });

    it('marks the camera with the icon of its source type, which may arrive late', () => {
        const { map, icons } = fakeMap();
        const stream: { sourceType?: string } = {};
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers', () => stream.sourceType);

        overlay.update(at(1));
        expect(icons.get('video-map-a-sensor')).toBe('video-map-source-unknown');

        stream.sourceType = 'rotor';
        overlay.update(at(2));
        expect(icons.get('video-map-a-sensor')).toBe('video-map-source-rotor');
    });

    it('draws the picture under its outline, scaled down to a size the map can take', () => {
        const { map, sources, layers } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers');
        overlay.update(at(1));

        overlay.project(video());

        const spec = sources.get('video-map-a-picture')!.spec;
        expect(spec.coordinates).toEqual(at(1).corners);
        expect(spec.canvas).toMatchObject({ width: 1280, height: 720 });
        expect(layers.indexOf('video-map-a-picture')).toBe(layers.indexOf('video-map-a-outline') - 1);

        overlay.remove();
    });

    it('moves the picture and outline with the camera', () => {
        const { map, sources } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers');
        overlay.update(at(1));
        overlay.project(video());

        overlay.update(at(2));

        expect(sources.get('video-map-a-picture')!.setCoordinates).toHaveBeenCalledWith(at(2).corners);
        expect(sources.get('video-map-a')!.setData).toHaveBeenCalledTimes(1);
        expect(overlay.footprint).toEqual(at(2));

        overlay.remove();
    });

    it('stays under the markers after a basemap is added above it', () => {
        const { map, layers } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers');
        overlay.update(at(1));
        layers.splice(layers.indexOf('markers'), 0, 'new-basemap');

        overlay.update(at(2));

        expect(layers.indexOf('new-basemap')).toBeLessThan(layers.indexOf('video-map-a-outline'));
        expect(layers.at(-1)).toBe('markers');
    });

    it('leaves layers alone which are already under the markers', () => {
        const { map, moved } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers');
        overlay.update(at(1));
        overlay.project(video());

        overlay.update(at(2));

        expect(moved).not.toHaveBeenCalled();
        overlay.remove();
    });

    it('hands the map one picture per video frame, where the browser tells of them', () => {
        const { map, sources } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers');
        overlay.update(at(1));
        const element = video();
        const frames: ((now: number, frame: object) => void)[] = [];
        element.requestVideoFrameCallback = (callback) => frames.push(callback as never);
        element.cancelVideoFrameCallback = vi.fn();
        const animation = vi.spyOn(window, 'requestAnimationFrame');

        overlay.project(element);

        const source = sources.get('video-map-a-picture')!;
        expect(source.spec.animate).toBe(false);
        expect(animation).not.toHaveBeenCalled();
        expect(source.pause).not.toHaveBeenCalled();

        frames.shift()!(0, {});
        expect(source.play).toHaveBeenCalledOnce();
        expect(source.pause).toHaveBeenCalledOnce();
        expect(frames).toHaveLength(1);

        overlay.remove();
        expect(element.cancelVideoFrameCallback).toHaveBeenCalled();
        animation.mockRestore();
    });

    it('takes the picture away and keeps the outline', () => {
        const { map, sources, layers } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a');
        overlay.update(at(1));
        overlay.project(video());

        overlay.unproject();

        expect(sources.has('video-map-a-picture')).toBe(false);
        expect(layers).not.toContain('video-map-a-picture');
        expect(layers).toContain('video-map-a-outline');
        expect(overlay.projecting).toBeUndefined();
    });

    it('leaves nothing behind', () => {
        const { map, sources, layers } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a', () => 'markers');
        overlay.update(at(1));
        overlay.project(video());

        overlay.remove();

        expect(layers).toEqual(['basemap', 'markers']);
        expect(sources.size).toBe(0);
    });

    it('stops drawing on a map which has been torn down', () => {
        const { map } = fakeMap();
        const cancel = vi.spyOn(window, 'cancelAnimationFrame');
        const overlay = new VideoMapOverlay(map, 'a');
        overlay.update(at(1));
        overlay.project(video());
        map.getLayer = () => {
            throw new TypeError('style is undefined');
        };

        expect(() => overlay.remove()).not.toThrow();
        expect(cancel).toHaveBeenCalled();
        cancel.mockRestore();
    });

    it('changes the opacity of the picture, also before it is drawn', () => {
        const { map, paint } = fakeMap();
        const overlay = new VideoMapOverlay(map, 'a');
        overlay.update(at(1));
        overlay.setOpacity(0.4);
        expect(paint).not.toHaveBeenCalled();

        overlay.project(video());
        overlay.setOpacity(0.5);

        expect(paint).toHaveBeenCalledWith('video-map-a-picture', 'raster-opacity', 0.5);
        overlay.remove();
    });
});
