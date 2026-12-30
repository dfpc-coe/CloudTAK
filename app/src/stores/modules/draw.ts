import router from '../../router.ts';
import { ref, reactive, shallowRef, shallowReactive } from 'vue';
import { Preferences } from '@capacitor/preferences';
import * as terraDraw from 'terra-draw';
import * as tilecover from '@mapbox/tile-cover';
import {
    TerraDrawMapLibreGLAdapter
} from 'terra-draw-maplibre-gl-adapter';
import { TerraRoute } from 'terra-route'
import {
    Routing,
    TerraDrawRouteSnapMode
} from 'terra-draw-route-snap-mode'

import { v4 as randomUUID } from 'uuid';
import * as mapgl from 'maplibre-gl'
import pointOnFeature from '@turf/point-on-feature';
import { coordEach } from '@turf/meta';
import { distance } from '@turf/distance';
import { area } from '@turf/area';
import type { GeoJSONFeatureId } from 'maplibre-gl'
import type COT from '../../base/cot.ts';
import Filter, { EDIT_HIDE_PREFIX } from '../../base/filter.ts';
import Icon from '../../base/icon.ts';
import { OriginMode } from '../../base/cot.ts';
import { createCircleEllipseShape } from '../../base/cot/ellipse.ts';
import { std, server } from '../../std.ts';
import type { Feature, FeatureCollection } from '../../types.ts';
import type { paths } from '@cloudtak/api-types';
import OverlayManager from '../../base/overlay.ts';

type AugmentedBasemapResponse = paths['/api/basemap']['get']['responses']['200']['content']['application/json']['items'][0];
import type { Polygon, Position, LineString, Feature as GeoJSONFeature, FeatureCollection as GeoJSONFeatureCollection } from 'geojson';
import type { useMapStore } from '../map.ts';

export enum DrawToolMode {
    STATIC = 'static',
    FREEHAND = 'freehand',
    SELECT = 'select',

    POINT = 'point',
    LINESTRING = 'linestring',
    SNAPPING = 'routesnap',
    POLYGON = 'polygon',
    RECTANGLE = 'angled-rectangle',
    CIRCLE = 'circle',
    SECTOR = 'sector',
}

const MIN_POLYGON_AREA = 1; // m²

export function isDegenerate(geometry: { type: string }): boolean {
    if (geometry.type === 'LineString') {
        const coords = (geometry as LineString).coordinates;
        return new Set(coords.map((c) => `${c[0]},${c[1]}`)).size < 2;
    }

    return geometry.type === 'Polygon' && area(geometry as Polygon) < MIN_POLYGON_AREA;
}

export default class DrawTool {
    private draw: terraDraw.TerraDraw;

    // The DrawTool instance is stored with markRaw() in the map store, so any
    // state the UI renders must be individually reactive (refs/reactive objects)
    private _editing = shallowRef<COT | null>(null);

    private _mode = ref<DrawToolMode>(DrawToolMode.STATIC);

    // Bumped on every TerraDraw change/history event to drive reactivity for canFinish/canUndo/canRedo
    private _changeCount = ref(0);

    public get editing(): COT | null {
        return this._editing.value;
    }

    public set editing(cot: COT | null) {
        this._editing.value = cot;
    }

    public get mode(): DrawToolMode {
        return this._mode.value;
    }

    public set mode(mode: DrawToolMode) {
        this._mode.value = mode;
    }

    public route: {
        graph: Routing;
        finder: TerraRoute & {
            setNetwork: (network: GeoJSONFeatureCollection<LineString>) => void;
            expandNetwork: (network: GeoJSONFeatureCollection<LineString>) => void;
        };
        tiles: Map<string, GeoJSONFeatureCollection<LineString>>;
        zoom: number;
        layer: string;
        definitions: Map<string, AugmentedBasemapResponse>;
    };

    private mapStore: ReturnType<typeof useMapStore>;

    // Contains coordinates to allow snapping to
    public snapping: Set<[number, number]>;

    public point: {
        type: string,
        /** Iconset icon as `<iconset uid>:<path>`, empty to use the type symbol */
        icon: string,
        drop: 'single' | 'multiple',
    };

    public lasso: {
        loading: boolean;
        overlay: string;
    }

    private _snappingOptions = ref<string[]>(['No Snapping']);

    public get snappingOptions(): string[] {
        return this._snappingOptions.value;
    }

    public set snappingOptions(options: string[]) {
        this._snappingOptions.value = options;
    }

    public get snappingLayer(): string {
        return this.route.layer;
    }

    public set snappingLayer(layer: string) {
        if (this.route.layer !== layer) {
             this.route.tiles.clear();
             this.route.graph.setNetwork({ type: 'FeatureCollection', features: [] });
        }

        this.route.layer = layer;

        const def = this.route.definitions.get(layer);

        if (def) {
            this.route.zoom = def.maxzoom;
        }

        if (this.route.layer === 'No Snapping') {
            if (this.mode === DrawToolMode.SNAPPING) {
               this.start(DrawToolMode.LINESTRING);
            }
        } else {
            if (this.mode === DrawToolMode.LINESTRING) {
                this.start(DrawToolMode.SNAPPING);
            } else if (this.mode === DrawToolMode.SNAPPING) {
                this.start(DrawToolMode.SNAPPING);
            }
        }
    }

    private pressedWhileDrawing = false;

    // Session undo/redo swaps the edited feature out and back in, which deselects it
    private replaying = false;

    /** True when a map click belongs to the draw tool, including the click that completed a draw */
    public get ownsClick(): boolean {
        return this.mode !== DrawToolMode.STATIC || this.pressedWhileDrawing;
    }

    public get canUndo(): boolean {
        void this._changeCount.value;

        return this.draw.enabled && this.draw.canUndo();
    }

    public get canRedo(): boolean {
        void this._changeCount.value;

        return this.draw.enabled && this.draw.canRedo();
    }

    public get canFinish(): boolean {
        // Access _changeCount to establish reactivity
        void this._changeCount.value;

        if (this.mode === DrawToolMode.SELECT) {
            return !!this.editing;
        }

        const features = this.draw.getSnapshot();
        const drawn = features.find((f) =>
            f.properties.mode === this.mode
            && !f.properties.closingPoint
            && !f.properties.coordinatePoint
            && !f.properties.snappingPoint
            && !f.properties.midPoint
            && !f.properties.selectionPoint
        );

        if (!drawn) return false;

        if (this.mode === DrawToolMode.LINESTRING || this.mode === DrawToolMode.SNAPPING) {
            const coords = (drawn.geometry as LineString).coordinates;
            return coords.length >= 2;
        } else if (this.mode === DrawToolMode.POLYGON) {
            const coords = (drawn.geometry as Polygon).coordinates;
            // Polygon ring needs at least 4 positions (3 unique + closing)
            return coords.length > 0 && coords[0].length >= 4;
        }

        return true;
    }

    constructor(mapStore: ReturnType<typeof useMapStore>) {
        this.mapStore = mapStore;

        this.mapStore.map.getCanvasContainer().addEventListener('pointerdown', () => {
            this.pressedWhileDrawing = this.mode !== DrawToolMode.STATIC;
        }, { capture: true });

        this.mapStore.map.on('moveend', async () => {
            if (this.mode !== DrawToolMode.SNAPPING) return;

            await this.updateGraph({
                expand: true
            });
        });


        const toCustom = (event: terraDraw.TerraDrawMouseEvent): Position | undefined => {
            let closest: {
                dist: number
                coord: Position
            } | undefined = undefined;

            for (const coord of this.snapping.values()) {
                const dist = distance([event.lng, event.lat], coord);

                if (!closest || (dist < closest.dist)) {
                    closest = { dist, coord }
                }
            }

            if (closest) {
                // Base Threshold / Math.pow(decayFactor, zoomLevel)
                const threshold = 1000 / Math.pow(2, this.mapStore.map.getZoom());

                if (closest.dist < threshold) {
                    return closest.coord;
                }

                return;
            } else {
                return;
            }
        }

        const routeFinder = new TerraRoute();

        const finder = Object.assign(routeFinder, {
            setNetwork: (network: GeoJSONFeatureCollection<LineString>) => routeFinder.buildRouteGraph(network),
            expandNetwork: (network: GeoJSONFeatureCollection<LineString>) => routeFinder.expandRouteGraph(network)
        });

        const graph = new Routing({
            network: {
                type: 'FeatureCollection' as const,
                features: []
            },
            useCache: true,
            routeFinder: finder
        })

        this.route = shallowReactive({
            finder,
            graph,
            tiles: new Map(),
            zoom: 12,
            layer: 'No Snapping',
            definitions: new Map()
        });

        const routeSnapMode = new TerraDrawRouteSnapMode({
            straightLineFallback: {
                canSnapBackToNetwork: true
            },
            routing: this.route.graph,
            maxPoints: 9999,
            styles: {
                lineStringColor: () => {
                    // RED
                    return '#990000';
                },
                routePointColor: () => {
                    // RED
                    return '#990000';
                }
            }
        });

        // Touch input emits no pointer moves between taps, so a tap in a click-move
        // draw gives no preview and leaves Freehand stuck - only allow drag to draw
        const drawInteraction = window.matchMedia('(pointer: coarse)').matches
            ? 'click-drag'
            : 'click-move-or-drag';

        const sessionLevel = new terraDraw.TerraDrawSessionUndoRedo();

        const replay = (step: () => boolean): boolean => {
            this.replaying = true;

            try {
                return step();
            } finally {
                this.replaying = false;

                if (this.editing && this.draw.hasFeature(this.editing.id)) {
                    this.draw.selectFeature(this.editing.id);
                }
            }
        };

        const sessionUndo = sessionLevel.undo.bind(sessionLevel);
        const sessionRedo = sessionLevel.redo.bind(sessionLevel);
        sessionLevel.undo = () => replay(sessionUndo);
        sessionLevel.redo = () => replay(sessionRedo);

        this.draw = new terraDraw.TerraDraw({
            adapter: new TerraDrawMapLibreGLAdapter({
                map: this.mapStore.map,
                // @ts-expect-error TS is complaining
                lib: mapgl
            }),
            idStrategy: {
                isValidId: (id: string | number): boolean => {
                    return typeof id === "string"
                },
                getId: (function () {
                    return function () {
                        return randomUUID()
                    };
                })()
            },
            undoRedo: {
                modeLevel: new terraDraw.TerraDrawModeUndoRedo(),
                sessionLevel,
                keyboardShortcuts: new terraDraw.TerraDrawUndoRedoKeyboardShortcuts()
            },
            modes: [
                new terraDraw.TerraDrawPointMode({
                    editable: true,
                    snapping: { toCustom, showSnappingPoint: true }
                }),
                new terraDraw.TerraDrawLineStringMode({
                    editable: true,
                    showCoordinatePoints: true,
                    snapping: { toCustom }
                }),
                new terraDraw.TerraDrawPolygonMode({
                    editable: true,
                    showCoordinatePoints: true,
                    snapping: { toCustom }
                }),
                routeSnapMode,
                new terraDraw.TerraDrawAngledRectangleMode({
                    showCoordinatePoints: true,
                    snapping: { toCustom }
                }),
                new terraDraw.TerraDrawFreehandMode({
                    drawInteraction
                }),
                new terraDraw.TerraDrawSectorMode({
                    showCoordinatePoints: true
                }),
                new terraDraw.TerraDrawCircleMode({
                    drawInteraction,
                    snapping: { toCustom }
                }),
                new terraDraw.TerraDrawSelectMode({
                    flags: {
                        polygon: {
                            feature: {
                                draggable: true,
                                coordinates: {
                                    snappable: true,
                                    deletable: true,
                                    midpoints: {
                                        draggable: true
                                    },
                                    draggable: true,
                                }
                            }
                        },
                        linestring: {
                            feature: {
                                draggable: true,
                                coordinates: {
                                    snappable: true,
                                    deletable: true,
                                    midpoints: {
                                        draggable: true
                                    },
                                    draggable: true,
                                }
                            }
                        },
                        point: {
                            feature: {
                                draggable: true,
                            }
                        }
                    }
                })
            ]
        });

        this.draw.on('finish', async (id, context) => {
            if (context.action === "draw") {
                if (this.mode === DrawToolMode.STATIC || this.editing) {
                    return;
                } else if (this.mode === DrawToolMode.FREEHAND) {
                    const feat = this.draw.getSnapshotFeature(id);
                    if (!feat) throw new Error('Could not find underlying marker');
                    this.removeFeature(id);
                    this.draw.clearUndoRedoHistory();
                    this.stop();

                    if (!this.lasso.overlay || this.lasso.overlay === "Map Features") {
                        const touching = await this.mapStore.worker.db.touching(feat.geometry as Polygon);

                        for (const cot of touching.values()) {
                            this.mapStore.selected.set(cot.id, cot);
                        }
                    } else {
                        const ov = OverlayManager.loadedByName(this.lasso.overlay);
                        if (!ov) throw new Error('Could not find overlay');

                        if (ov.mode === 'mission' && ov.mode_id) {
                            const touching = await this.mapStore.worker.db.touching(feat.geometry as Polygon, {
                                mission: ov.mode_id
                            });

                            for (const cot of touching.values()) {
                                this.mapStore.selected.set(cot.id, cot);
                            }

                            return;
                        }

                        this.lasso.loading = true;

                        try {
                            const res = await server.POST('/api/basemap/{:basemapid}/feature', {
                                params: { path: { ':basemapid': Number(ov.mode_id) } },
                                body: {
                                    polygon: feat.geometry as Polygon
                                }
                            });

                            if (res.error) throw new Error(res.error.message);

                            const fc = res.data as FeatureCollection;

                            mapStore.toImport = fc.features.map((f) => {
                                const id = randomUUID();

                                return {
                                    id,
                                    type: 'Feature',
                                    path: '/',
                                    properties: {
                                       id,
                                       type: 'u-d-p',
                                       how: 'h-g-i-g-o',
                                       color: '#00FF00',
                                       archived: true,
                                       time: new Date().toISOString(),
                                       start: new Date().toISOString(),
                                       stale: new Date().toISOString(),
                                       center: pointOnFeature(f).geometry.coordinates,
                                       callsign: String(f.properties?.title || 'New Feature')
                                    },
                                    geometry: f.geometry
                                }
                            });

                            this.lasso.loading = false;
                        } catch (err) {
                            this.lasso.loading = false;
                            console.error(err);
                            throw new Error('Error fetching lasso features', { cause: err });
                        }
                    }
                } else {
                    const storeFeat = this.draw.getSnapshotFeature(id);
                    if (!storeFeat) throw new Error('Could not find underlying marker');

                    if (isDegenerate(storeFeat.geometry)) {
                        this.removeFeature(id);
                        return;
                    }

                    const now = new Date();
                    const feat: Feature = {
                        id: String(id),
                        type: 'Feature',
                        path: '/',
                        properties: {
                            id: String(id),
                            type: 'u-d-p',
                            how: 'h-g-i-g-o',
                            archived: true,
                            callsign: 'New Feature',
                            time: now.toISOString(),
                            start: now.toISOString(),
                            stale: new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString(),
                            center: [0,0]
                        },
                        geometry: JSON.parse(JSON.stringify(storeFeat.geometry))
                    };

                    if (
                        this.mode === DrawToolMode.POLYGON
                        || this.mode === DrawToolMode.RECTANGLE
                        || this.mode === DrawToolMode.SECTOR
                    ) {
                        feat.properties.type = 'u-d-f';
                    } else if (this.mode === DrawToolMode.LINESTRING || this.mode === DrawToolMode.SNAPPING) {
                        feat.properties.type = 'u-d-f';
                    } else if (this.mode === DrawToolMode.CIRCLE) {
                        feat.properties.type = 'u-d-c-c';

                        const radius = storeFeat.properties.radiusKilometers ? (Number(storeFeat.properties.radiusKilometers) * 1000) : 100;

                        feat.properties.shape = createCircleEllipseShape(radius);
                    } else if (this.mode === DrawToolMode.POINT) {
                        feat.properties.type = this.point.type
                        feat.properties["marker-opacity"] = 1;

                        if (this.point.type === 'u-d-p') {
                            feat.properties["marker-color"] = '#00FF00';
                        }

                        this.applyPointIcon(feat);
                    }

                    this.removeFeature(id);
                    this.draw.clearUndoRedoHistory();

                    const keepDropping = this.mode === DrawToolMode.POINT && this.point.drop === 'multiple';
                    if (!keepDropping) await this.stop();

                    await this.mapStore.worker.db.add(feat, {
                        authored: true,
                        // Newly drawn - its id cannot already be in a Mission
                        skipMissionLookup: true
                    });

                    await this.mapStore.refresh();

                    if (!keepDropping) router.push(`/cot/${feat.properties.id}`);
                }
            }
        })

        // Deselect event is for editing existing features
        this.draw.on('deselect', async () => {
            if (!this.editing || this.replaying) return;

            const feat = this.draw.getSnapshotFeature(this.editing.id);

            if (!feat) throw new Error('Could not find underlying marker');

            delete feat.properties.center;

            const editing = this.editing;

            await this.stop();

            await this.mapStore.worker.db.add(feat as Feature, {
                authored: true
            });

            await this.mapStore.refresh();

            if (editing && editing.origin.mode === OriginMode.MISSION && editing.origin.mode_id) {
                await this.mapStore.loadMission(editing.origin.mode_id);
            } else {
                await this.mapStore.worker.db.unhide(editing.id);
                await this.mapStore.refresh();
            }
        });

        this.draw.on('change', () => {
            this._changeCount.value++;
        });

        this.draw.on('history', () => {
            this._changeCount.value++;
        });

        this.mode = DrawToolMode.STATIC;
        this.snapping = new Set();
        this.editing = null;

        this.point = reactive({
            type: this.mapStore.defaultPointType,
            icon: '',
            drop: 'single'
        })

        this.lasso = reactive({
            loading: false,
            overlay: 'Map Features'
        })
    }

    async populateSnappingLayers(): Promise<void> {
        const { data } = await server.GET('/api/basemap', {
            params: {
                query: {
                    limit: 100,
                    page: 0,
                    order: 'asc',
                    sort: 'name',
                    filter: '',
                    snapping: true,
                    hidden: 'all',
                    overlay: true
                }
            }
        });

        this.route.definitions.clear();

        if (data && data.items.length) {
            for (const item of data.items) {
                item.minzoom = item.minzoom ? Number(item.minzoom) : 0;
                item.maxzoom = item.maxzoom ? Number(item.maxzoom) : 22;
                this.route.definitions.set(item.name, item);
            }

            this.snappingOptions = ['No Snapping'].concat(data.items.map((b) => b.name));
            this.mapStore.hasSnapping = true;
        } else {
            this.snappingOptions = ['No Snapping'];
            this.mapStore.hasSnapping = false;
        }
    }

    async updateGraph(
        opts: {
            expand?: boolean
        } = {}
    ): Promise<void> {
        let newFeatures: GeoJSONFeature<LineString>[] = [];

        const bounds = this.mapStore.map.getBounds();
        const geom: Polygon = {
            type: 'Polygon',
            coordinates: [[
                bounds.getNorthWest().toArray(),
                bounds.getNorthEast().toArray(),
                bounds.getSouthEast().toArray(),
                bounds.getSouthWest().toArray(),
                bounds.getNorthWest().toArray()
            ]]
        };

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const tiles = tilecover.tiles(geom as any, {
            min_zoom: this.route.zoom,
            max_zoom: this.route.zoom
        });

        const load: Promise<GeoJSONFeatureCollection<LineString>>[] = [];

        for (const tile of tiles) {
            const tileId = tile.join('/');
            if (this.route.tiles.has(tileId)) continue;

            const p = (async () => {
                 const [x, y, z] = tile;

                 const def = this.route.definitions.get(this.route.layer);
                 if (!def || !def.url) throw new Error('No definition found for layer');

                 let finalUrl = def.url
                     .replace('{z}', String(z))
                     .replace('{x}', String(x))
                     .replace('{y}', String(y));

                 // Remove extension (e.g. .pbf, .mvt) and append /features
                 finalUrl = finalUrl.replace(/\.[a-z0-9]+$/i, '') + '/features';

                 const url = new URL(finalUrl);
                 const { value: token } = await Preferences.get({ key: 'token' });
                 if (token) url.searchParams.set('token', token);
                 url.searchParams.set('type', 'LineString');
                 url.searchParams.set('multi', 'false');

                 try {
                     const fc = await std(url) as GeoJSONFeatureCollection<LineString>;
                     this.route.tiles.set(tileId, fc);
                     return fc;
                 } catch (err) {
                     console.error(err);
                     return { type: 'FeatureCollection', features: [] } as GeoJSONFeatureCollection<LineString>;
                 }
            })();

            load.push(p);
        }

        if (load.length) {
            const results = await Promise.all(load);
            newFeatures = results.flatMap(fc => fc.features);
        }

        if (newFeatures.length) {
            const newNetwork = {
                type: 'FeatureCollection',
                features: newFeatures
            } as GeoJSONFeatureCollection<LineString>;

            if (opts?.expand) {
                this.route.graph.expandRouteNetwork(newNetwork);
            } else {
                this.route.graph.setNetwork(newNetwork);
            }
        } else if (!opts?.expand) {
            // Initial load but no tiles found? Or all tiles already cached?
            // If all cached, and !expand, we should setNetwork to all cached (to be safe/consistent)
             const allFeatures = Array.from(this.route.tiles.values()).flatMap(fc => fc.features);
             this.route.graph.setNetwork({
                 type: 'FeatureCollection',
                 features: allFeatures
             } as GeoJSONFeatureCollection<LineString>);
        }

        const source = this.mapStore.map.getSource('snapping-graph-source') as mapgl.GeoJSONSource;

        const allFeatures = Array.from(this.route.tiles.values()).flatMap(fc => fc.features);
        const network = {
            type: 'FeatureCollection',
            features: allFeatures
        } as GeoJSONFeatureCollection<LineString>;

        if (source) {
            source.setData(network);
        } else {
            this.mapStore.map.addSource('snapping-graph-source', {
                type: 'geojson',
                data: network
            });
            this.mapStore.map.addLayer({
                id: 'snapping-graph-layer',
                type: 'line',
                source: 'snapping-graph-source',
                layout: {
                    'line-join': 'round',
                    'line-cap': 'round'
                },
                paint: {
                    'line-color': '#5fb7ce',
                    'line-width': 2,
                    'line-dasharray': [2, 2],
                    'line-opacity': 0.8
                }
            });
        }
    }

    async removeNetwork(): Promise<void> {
        this.route.tiles.clear();
        this.route.graph.setNetwork({
            type: 'FeatureCollection',
            features: []
        });

        if (this.mapStore.map.getLayer('snapping-graph-layer')) {
            this.mapStore.map.removeLayer('snapping-graph-layer');
        }

        if (this.mapStore.map.getSource('snapping-graph-source')) {
            this.mapStore.map.removeSource('snapping-graph-source');
        }
    }


    async start(mode: DrawToolMode, opts: { icon?: string } = {}): Promise<void> {
        if (mode !== DrawToolMode.SNAPPING) {
            await this.removeNetwork();
        }

        this.point.type = this.mapStore.defaultPointType;
        this.point.icon = opts.icon ?? '';
        this.point.drop = 'single';

        if (mode === DrawToolMode.LINESTRING && this.route.layer !== 'No Snapping') {
            this.route.layer = 'No Snapping';
            this.route.tiles.clear();
            this.route.graph.setNetwork({ type: 'FeatureCollection', features: [] });
        }

        this.mode = mode;

        if (mode === DrawToolMode.SNAPPING) {
            await this.updateGraph();

            this.draw.start();

            this.draw.updateModeOptions(DrawToolMode.SNAPPING, {
                routing: this.route.graph,
            });

            this.draw.setMode(mode)
        } else {
            this.draw.start();
            this.draw.setMode(mode)

            await this.refreshSnapping();
        }
    }

    /**
     * Reload the vertex snapping set for the current map bounds from
     * Map Features and any visible Mission overlays
     */
    async refreshSnapping(): Promise<void> {
        this.snapping = await this.mapStore.worker.db.snapping(
            this.mapStore.map.getBounds().toArray(),
            {
                missions: OverlayManager.visible('mission')
                    .map((overlay) => overlay.mode_id)
                    .filter((guid): guid is string => !!guid)
            }
        );
    }

    undo(): void {
        if (this.canUndo) this.draw.undo();
    }

    redo(): void {
        if (this.canRedo) this.draw.redo();
    }

    async finish(): Promise<void> {
        if (this.mode === DrawToolMode.SELECT && this.editing) {
            // For editing mode, deselectFeature triggers the 'deselect' handler which saves
            this.draw.deselectFeature(this.editing.id);
        } else if (
            this.mode === DrawToolMode.LINESTRING
            || this.mode === DrawToolMode.POLYGON
            || this.mode === DrawToolMode.SNAPPING
        ) {
            // These modes respond to Enter key to finish drawing
            const canvas = this.mapStore.map.getCanvas();
            canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
        } else {
            // For modes that auto-complete (point, circle, rectangle, sector, freehand),
            // look for a completed feature in the snapshot and process it
            const features = this.draw.getSnapshot();
            const drawn = features.find((f) =>
                f.properties.mode === this.mode
                && !f.properties.closingPoint
                && !f.properties.coordinatePoint
                && !f.properties.snappingPoint
                && !f.properties.midPoint
                && !f.properties.selectionPoint
            );

            if (drawn && isDegenerate(drawn.geometry)) {
                this.removeFeature(drawn.id as string);
                await this.stop();
            } else if (drawn) {
                const now = new Date();
                const feat: Feature = {
                    id: String(drawn.id),
                    type: 'Feature',
                    path: '/',
                    properties: {
                        id: String(drawn.id),
                        type: 'u-d-p',
                        how: 'h-g-i-g-o',
                        archived: true,
                        callsign: 'New Feature',
                        time: now.toISOString(),
                        start: now.toISOString(),
                        stale: new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString(),
                        center: [0, 0]
                    },
                    geometry: JSON.parse(JSON.stringify(drawn.geometry))
                };

                if (this.mode === DrawToolMode.RECTANGLE || this.mode === DrawToolMode.SECTOR) {
                    feat.properties.type = 'u-d-f';
                } else if (this.mode === DrawToolMode.CIRCLE) {
                    feat.properties.type = 'u-d-c-c';
                    const radius = drawn.properties.radiusKilometers ? (Number(drawn.properties.radiusKilometers) * 1000) : 100;
                    feat.properties.shape = createCircleEllipseShape(radius);
                } else if (this.mode === DrawToolMode.POINT) {
                    feat.properties.type = this.point.type;
                    feat.properties["marker-opacity"] = 1;
                    feat.properties["marker-color"] = this.point.type === 'u-d-p' ? '#00FF00' : '#FFFFFF';
                    this.applyPointIcon(feat);
                }

                this.removeFeature(drawn.id as string);
                await this.stop();
                await this.mapStore.worker.db.add(feat, { authored: true });
                await this.mapStore.refresh();
                router.push(`/cot/${feat.properties.id}`);
            } else {
                await this.stop();
            }
        }
    }

    private applyPointIcon(feat: Feature): void {
        if (!this.point.icon) return;

        feat.properties.icon = this.point.icon;
        feat.properties["marker-color"] = '#FFFFFF';

        const name = Icon.leaf(Icon.parse(this.point.icon)?.path ?? '');
        if (name) feat.properties.callsign = name;
    }

    async stop(refresh = true): Promise<void> {
        this.mode = DrawToolMode.STATIC;

        await this.removeNetwork();

        // Reset cursor to default BEFORE stopping draw operations
        this.mapStore.map.getCanvas().style.cursor = '';

        if (this.draw.enabled) this.draw.clearUndoRedoHistory();

        this.draw.stop();
        this.snapping.clear()

        if (!this.editing) return;

        await Filter.delete({ external: `${EDIT_HIDE_PREFIX}${this.editing.id}` });

        if (refresh) {
            if (this.editing && this.editing.origin.mode === OriginMode.MISSION && this.editing.origin.mode_id) {
                await this.mapStore.loadMission(this.editing.origin.mode_id);
                this.editing = null;
            } else {
                await this.mapStore.worker.db.unhide(this.editing.id);
                this.editing = null;

                await this.mapStore.refresh();
            }
        }
    }

    async edit(cot: COT) {
        this.editing = cot;

        this.start(DrawToolMode.SELECT);

        try {
            const feat = cot.as_feature({ clone: true });
            if (feat.geometry.type === 'Polygon') {
                feat.properties.mode = 'polygon';
            } else if (feat.geometry.type === 'LineString') {
                feat.properties.mode = 'linestring';
            } else if (feat.geometry.type === 'Point') {
                feat.properties.mode = 'point';
            }

            coordEach(feat, (coord) => {
                if (coord.length > 2) {
                    coord.splice(2, coord.length - 2);
                }

                // Ensure precision is within bounds
                for (let i = 0; i < coord.length; i++) {
                    coord[i] = Math.round(coord[i] * Math.pow(10, 9)) / Math.pow(10, 9);
                }
            });

            await Filter.create(
                cot.properties.callsign + ' Hidden',
                `${EDIT_HIDE_PREFIX}${cot.id}`,
                'AtlasDatabase',
                true,
                `id = ${JSON.stringify(cot.id)}`
           )

            if (cot.origin.mode === OriginMode.MISSION && cot.origin.mode_id) {
                await this.mapStore.loadMission(cot.origin.mode_id);
            } else {
                await this.mapStore.worker.db.hide(cot.id);
                await this.mapStore.refresh();
            }

            const errorStatus = this.draw.addFeatures([feat as terraDraw.GeoJSONStoreFeatures]).filter((status) => {
                return !status.valid;
            });

            if (errorStatus.length) {
                throw new Error('Error editing this feature: ' + errorStatus[0].reason)
            }

            this.draw.clearUndoRedoHistory();
            this.draw.selectFeature(cot.id);
        } catch (err) {
            await this.stop();

            throw err;
        }
    }

    getFeature(id: GeoJSONFeatureId) {
        return this.draw.getSnapshotFeature(id);
    }

    removeFeature(id: GeoJSONFeatureId): void {
        return this.draw.removeFeatures([id]);
    }
}
