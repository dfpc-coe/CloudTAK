import { defineStore } from 'pinia';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { LineString, Position } from 'geojson';
import KV from '../../base/kv.ts';
import RoutingControl from '../../lib/routing/main.ts';
import type { NavigationState, NavigationDirection, NavigationMode } from '../../lib/routing/main.ts';
import { useMapStore } from '../../stores/map.ts';
import { LocationState } from '../../utils/events.ts';

const KV_COT = 'routing::cotId';
const KV_CALLSIGN = 'routing::callsign';

// Outside the store's state: a MapLibre control must not be made reactive
let control: RoutingControl | undefined;

function kvPut(key: string, value: string): void {
    KV.update(key, value).catch((err) => console.warn(`Failed to persist ${key}`, err));
}

function kvDelete(key: string): void {
    KV.delete(key).catch((err) => console.warn(`Failed to remove persisted ${key}`, err));
}

export type NavigationTarget = {
    id?: string;
    name?: string;
    coordinates?: Position;
};

export const useNavigationStore = defineStore('navigation', {
    state: (): {
        active: boolean;
        cotId: string | null;
        callsign: string | null;
        direction: NavigationDirection;
        mode: NavigationMode;
        destination: Position | null;
        state: NavigationState | null;
    } => {
        return {
            active: false,
            cotId: null,
            callsign: null,
            direction: 'forward',
            mode: 'route',
            destination: null,
            state: null
        }
    },
    actions: {
        /**
         * Add the routing control to a newly created map and rehydrate any
         * navigation persisted in the KV store so it survives a page refresh
         */
        attach: async function(map: MapLibreMap): Promise<void> {
            const attached = new RoutingControl({
                onUpdate: (state) => {
                    this.state = state;
                }
            });

            control = attached;
            map.addControl(attached);

            if (!await attached.restore()) return;
            if (control !== attached || this.active) return;

            this.adopt(attached, {
                cotId: (await KV.value(KV_COT)) || null,
                callsign: (await KV.value(KV_CALLSIGN)) || undefined
            });
        },
        /**
         * The map is gone, and its controls with it - persisted navigation
         * is left in place for the next map
         */
        detach: function(): void {
            control = undefined;
            this.$reset();
        },
        syncLocation: function(): void {
            if (!this.active || !control) return;

            const mapStore = useMapStore();

            if (mapStore.location === LocationState.Disabled || !mapStore.gpsCoordinates) {
                control.setLocation(null);
            } else {
                control.setLocation(mapStore.gpsCoordinates);
            }
        },
        adopt: function(from: RoutingControl, target: { cotId: string | null; callsign?: string }): void {
            this.active = true;
            this.cotId = target.cotId;
            this.mode = from.getMode() || 'route';
            this.destination = from.getDestination();
            this.callsign = target.callsign || (this.mode === 'point' ? 'Destination' : 'Route');
            this.direction = from.getDirection();

            this.syncLocation();
        },
        commit: function(from: RoutingControl, cotId: string | null, callsign?: string): void {
            this.adopt(from, { cotId, callsign });

            if (cotId) {
                kvPut(KV_COT, cotId);
            } else {
                kvDelete(KV_COT);
            }

            kvPut(KV_CALLSIGN, this.callsign || '');
        },
        /**
         * Navigate to a Point CoT or along a Route (b-m-r LineString) CoT
         */
        start: async function(cotId: string): Promise<void> {
            if (!control) return;

            const cot = await useMapStore().worker.db.get(cotId, { mission: true });
            if (!cot) throw new Error('Unable to load feature for navigation');

            const feature = cot.as_feature();

            if (feature.geometry.type === 'Point') {
                control.setDestination(feature.geometry.coordinates);
            } else if (cot.is_route) {
                control.setRoute({
                    type: 'Feature',
                    properties: {},
                    geometry: feature.geometry as LineString
                });
            } else {
                throw new Error('Navigation is only supported for Point and Route (b-m-r LineString) features');
            }

            this.commit(control, cotId, feature.properties.callsign);
        },
        /**
         * Navigate straight-line to a coordinate that is not backed by a CoT
         * (Overlay/Basemap features, Query Mode coordinates)
         */
        to: function(destination: Position, callsign?: string): void {
            if (!control) return;

            control.setDestination(destination);

            this.commit(control, null, callsign);
        },
        stop: function(): void {
            if (control) control.clear();

            this.$reset();

            kvDelete(KV_COT);
            kvDelete(KV_CALLSIGN);
        },
        /**
         * Whether navigation is under way to a CoT, by id, or to a place
         * that is not backed by one, by its coordinates
         */
        isTarget: function(target: NavigationTarget): boolean {
            if (!this.active) return false;
            if (this.cotId) return this.cotId === target.id;

            const coords = target.coordinates;
            return !!coords
                && !!this.destination
                && this.destination[0] === coords[0]
                && this.destination[1] === coords[1];
        },
        toggle: async function(target: NavigationTarget): Promise<void> {
            if (this.isTarget(target)) {
                this.stop();
            } else if (target.id && (!target.coordinates || await useMapStore().worker.db.get(target.id))) {
                await this.start(target.id);
            } else if (target.coordinates) {
                this.to(target.coordinates.slice(0, 2), target.name);
            }
        },
        reverse: function(): void {
            if (!control || !this.active || this.mode === 'point') return;

            control.reverse();
            this.direction = control.getDirection();
        }
    }
})
