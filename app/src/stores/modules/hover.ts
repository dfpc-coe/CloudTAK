import type { Map as MapLibreMap, MapMouseEvent, MapGeoJSONFeature, PointLike } from 'maplibre-gl';

export interface HoverTarget {
    layerIds: string[];
    /** The pointer moved onto a feature of these layers */
    enter?: () => void;
    /** The pointer is over these features, top-most first */
    move?: (features: MapGeoJSONFeature[]) => void;
    /** The pointer left the layers' features or the map */
    leave?: () => void;
}

/**
 * Hover for every registered set of layers from one hit-test per frame.
 * MapLibre's layer-scoped mouseenter/mousemove/mouseleave listeners each run
 * their own queryRenderedFeatures on every mousemove.
 */
class HoverDispatcher {
    private readonly targets = new Map<HoverTarget, boolean>();
    private point: PointLike | null = null;
    private frame: number | undefined;

    private readonly onMove = (event: MapMouseEvent) => {
        this.point = event.point;
        if (this.frame === undefined) this.frame = requestAnimationFrame(this.flush);
    };

    private readonly onOut = () => {
        this.cancel();
        for (const target of this.inside()) this.leave(target);
    };

    private readonly flush = () => {
        this.frame = undefined;
        const point = this.point;
        if (!point || this.map.isMoving()) return;

        const owners = new Map<string, HoverTarget>();
        for (const target of this.targets.keys()) {
            for (const id of target.layerIds) {
                if (this.map.getLayer(id)) owners.set(id, target);
            }
        }

        const hits = new Map<HoverTarget, MapGeoJSONFeature[]>();
        if (owners.size) {
            for (const feat of this.map.queryRenderedFeatures(point, { layers: Array.from(owners.keys()) })) {
                const target = owners.get(feat.layer.id);
                if (!target) continue;
                const features = hits.get(target);
                if (features) features.push(feat);
                else hits.set(target, [feat]);
            }
        }

        // Leaves first so one target's leave cannot undo the cursor another's enter sets
        for (const target of this.inside()) {
            if (!hits.has(target)) this.leave(target);
        }

        for (const [target, features] of hits) {
            if (!this.targets.has(target)) continue;
            if (!this.targets.get(target)) {
                this.targets.set(target, true);
                target.enter?.();
            }
            target.move?.(features);
        }
    };

    constructor(private readonly map: MapLibreMap) {
        map.on('mousemove', this.onMove);
        map.on('mouseout', this.onOut);
    }

    get size(): number {
        return this.targets.size;
    }

    add(target: HoverTarget): void {
        this.targets.set(target, false);
    }

    remove(target: HoverTarget): void {
        this.targets.delete(target);
    }

    destroy(): void {
        this.cancel();
        this.map.off('mousemove', this.onMove);
        this.map.off('mouseout', this.onOut);
    }

    private inside(): HoverTarget[] {
        return Array.from(this.targets).filter(([, inside]) => inside).map(([target]) => target);
    }

    private leave(target: HoverTarget): void {
        if (!this.targets.has(target)) return;
        this.targets.set(target, false);
        target.leave?.();
    }

    private cancel(): void {
        if (this.frame !== undefined) cancelAnimationFrame(this.frame);
        this.frame = undefined;
        this.point = null;
    }
}

const dispatchers = new WeakMap<MapLibreMap, HoverDispatcher>();

/** Track hover over the target's layers; returns the function that stops it */
export function addHover(map: MapLibreMap, target: HoverTarget): () => void {
    let dispatcher = dispatchers.get(map);
    if (!dispatcher) {
        dispatcher = new HoverDispatcher(map);
        dispatchers.set(map, dispatcher);
    }
    dispatcher.add(target);

    return () => {
        const current = dispatchers.get(map);
        if (!current) return;
        current.remove(target);
        if (current.size) return;
        current.destroy();
        dispatchers.delete(map);
    };
}
