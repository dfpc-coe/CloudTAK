import type { Map as MapLibreMap, CanvasSource, GeoJSONSource } from 'maplibre-gl';
import type { Footprint } from '../components/util/video/klv.ts';
import { sourceBadge, BADGE_PIXEL_RATIO } from './video-source-badge.ts';

/** Longest edge of the picture handed to the map */
const MAX_EDGE = 1280;
/** Never hold telemetry back longer than this to match the delay of the video */
const MAX_DELAY_MS = 2000;
const SHAPE_LAYERS = ['outline', 'ray', 'centre', 'sensor'];

/**
 * One video stream drawn on the map: the outline of what the camera sees, the
 * camera and, once `project()` is called, the picture itself inside the outline
 */
export default class VideoMapOverlay {
    private readonly map: MapLibreMap;
    private readonly shapes: string;
    private readonly picture: string;
    /** The layer to draw below, so markers stay on top of the video */
    private readonly below: () => string | undefined;
    /** What the camera is mounted on, which picks the icon marking it */
    private readonly sourceType: () => string | undefined;

    private current?: Footprint;
    private video?: HTMLVideoElement;
    private canvas?: HTMLCanvasElement;
    private frame?: number;
    private frameCallback?: number;
    private timers = new Set<ReturnType<typeof setTimeout>>();
    private delay = 0;
    private opacity = 0.85;

    constructor(
        map: MapLibreMap,
        uid: string,
        below: () => string | undefined = () => undefined,
        sourceType: () => string | undefined = () => undefined
    ) {
        this.map = map;
        this.shapes = `video-map-${uid}`;
        this.picture = `video-map-${uid}-picture`;
        this.below = below;
        this.sourceType = sourceType;
    }

    get footprint(): Footprint | undefined {
        return this.current;
    }

    /** The video whose picture is on the map, if any */
    get projecting(): HTMLVideoElement | undefined {
        return this.video;
    }

    /**
     * Move to a new footprint. The video plays a little behind the telemetry
     * that came with it, so the move is held back by the same amount
     */
    update(next: Footprint): void {
        if (!this.current || !this.delay) {
            this.draw(next);
            return;
        }

        const timer = setTimeout(() => {
            this.timers.delete(timer);
            this.draw(next);
        }, this.delay);
        this.timers.add(timer);
    }

    /** Draw the picture of `video` inside the outline */
    project(video: HTMLVideoElement): void {
        this.unproject();
        if (!this.current || !video.videoWidth) return;

        this.video = video;
        this.canvas = document.createElement('canvas');
        this.paint();

        // Where the browser tells when a frame is shown, the map is only redrawn for a new one
        const perFrame = typeof video.requestVideoFrameCallback === 'function';

        this.map.addSource(this.picture, {
            type: 'canvas',
            canvas: this.canvas,
            coordinates: this.current.corners,
            animate: !perFrame
        });
        this.map.addLayer({
            id: this.picture,
            type: 'raster',
            source: this.picture,
            paint: { 'raster-opacity': this.opacity, 'raster-fade-duration': 0 }
        }, this.map.getLayer(`${this.shapes}-outline`) ? `${this.shapes}-outline` : undefined);

        if (perFrame) {
            this.onVideoFrame(video);
        } else {
            const tick = () => {
                this.paint();
                this.frame = requestAnimationFrame(tick);
            };
            this.frame = requestAnimationFrame(tick);
        }
    }

    unproject(): void {
        if (this.frame !== undefined) cancelAnimationFrame(this.frame);
        if (this.frameCallback !== undefined) this.video?.cancelVideoFrameCallback?.(this.frameCallback);
        this.frame = this.frameCallback = undefined;
        this.video = this.canvas = undefined;

        if (this.map.getLayer(this.picture)) this.map.removeLayer(this.picture);
        if (this.map.getSource(this.picture)) this.map.removeSource(this.picture);
    }

    setOpacity(opacity: number): void {
        this.opacity = opacity;
        if (this.map.getLayer(this.picture)) this.map.setPaintProperty(this.picture, 'raster-opacity', opacity);
    }

    remove(): void {
        for (const timer of this.timers) clearTimeout(timer);
        this.timers.clear();
        this.current = undefined;

        try {
            this.unproject();
            for (const layer of SHAPE_LAYERS) {
                if (this.map.getLayer(`${this.shapes}-${layer}`)) this.map.removeLayer(`${this.shapes}-${layer}`);
            }
            if (this.map.getSource(this.shapes)) this.map.removeSource(this.shapes);
        } catch {
            // A map which has been torn down takes its layers with it
        }
    }

    private paint(): void {
        const { video, canvas } = this;
        if (!video?.videoWidth || !canvas) return;

        const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
        const width = Math.round(video.videoWidth * scale);
        const height = Math.round(video.videoHeight * scale);
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        canvas.getContext('2d')?.drawImage(video, 0, 0, width, height);
    }

    /** Hand each new frame to the map, and learn how long it took from arriving to being shown */
    private onVideoFrame(video: HTMLVideoElement): void {
        this.frameCallback = video.requestVideoFrameCallback((_now, frame) => {
            if (frame.receiveTime !== undefined) {
                const delay = Math.min(Math.max(frame.expectedDisplayTime - frame.receiveTime, 0), MAX_DELAY_MS);
                this.delay = this.delay ? this.delay * 0.9 + delay * 0.1 : delay;
            }

            this.paint();
            // A canvas source takes in its canvas once each time it is paused
            const source = this.map.getSource<CanvasSource>(this.picture);
            source?.play();
            source?.pause();

            this.onVideoFrame(video);
        });
    }

    private data(footprint: Footprint): GeoJSON.FeatureCollection {
        const feature = (kind: string, geometry: GeoJSON.Geometry): GeoJSON.Feature => {
            return { type: 'Feature', properties: { kind }, geometry };
        };

        const features = [
            feature('outline', { type: 'LineString', coordinates: [...footprint.corners, footprint.corners[0]] }),
            feature('centre', { type: 'Point', coordinates: footprint.centre })
        ];
        if (footprint.sensor) {
            features.push(
                feature('ray', { type: 'LineString', coordinates: [footprint.sensor, footprint.centre] }),
                feature('sensor', { type: 'Point', coordinates: footprint.sensor })
            );
        }

        return { type: 'FeatureCollection', features };
    }

    private draw(next: Footprint): void {
        this.current = next;

        const source = this.map.getSource<GeoJSONSource>(this.shapes);
        if (source) {
            source.setData(this.data(next));
            // The stream's details can arrive after its telemetry
            const badge = this.badge();
            const layer = `${this.shapes}-sensor`;
            if (this.map.getLayoutProperty(layer, 'icon-image') !== badge) {
                this.map.setLayoutProperty(layer, 'icon-image', badge);
            }
        } else {
            this.addShapes(next);
        }
        this.map.getSource<CanvasSource>(this.picture)?.setCoordinates(next.corners);

        // A basemap added later lands above these layers, so put them back under the markers
        const below = this.below();
        if (!below) return;
        const layers = [this.picture, ...SHAPE_LAYERS.map((l) => `${this.shapes}-${l}`)].filter((l) => this.map.getLayer(l));
        // Moving a layer makes the map place every label again, even if it ends up where it was
        const order = this.map.getLayersOrder();
        const anchor = order.indexOf(below);
        if (anchor < 0 || layers.every((layer, i) => order[anchor - layers.length + i] === layer)) return;
        for (const layer of layers) this.map.moveLayer(layer, below);
    }

    private addShapes(footprint: Footprint): void {
        this.map.addSource(this.shapes, { type: 'geojson', data: this.data(footprint) });

        const only = (kind: string): ['==', ['get', string], string] => ['==', ['get', 'kind'], kind];
        const id = (kind: string) => ({ id: `${this.shapes}-${kind}`, source: this.shapes, filter: only(kind) });
        const below = this.below();

        this.map.addLayer({ ...id('outline'), type: 'line', paint: { 'line-color': '#ffffff', 'line-width': 2.5 } }, below);
        this.map.addLayer({ ...id('ray'), type: 'line', paint: { 'line-color': '#ffffff', 'line-width': 1.5, 'line-dasharray': [3, 3] } }, below);
        this.map.addLayer({ ...id('centre'), type: 'circle', paint: { 'circle-radius': 4, 'circle-color': '#f44336', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } }, below);
        this.map.addLayer({ ...id('sensor'), type: 'symbol', layout: { 'icon-image': this.badge(), 'icon-allow-overlap': true, 'icon-ignore-placement': true } }, below);
    }

    /** The map image marking the camera, added to the map if it is not there yet */
    private badge(): string {
        const sourceType = this.sourceType() ?? 'unknown';
        const image = `video-map-source-${sourceType}`;
        if (!this.map.hasImage(image)) {
            const drawn = sourceBadge(sourceType);
            if (drawn) this.map.addImage(image, drawn, { pixelRatio: BADGE_PIXEL_RATIO });
        }
        return image;
    }
}
