
/*
* AtlasConnection - Maintain the WebSocket connection with CloudTAK Server
*/

import { server, bearer } from '../std.ts';
import { db, withDbRetry, isDatabaseSuspended, deferFeaturePersist, takeDeferredFeatureIds } from '../database.ts';
import type { DBSubscriptionChanges, DBFeature } from '../database.ts';
import { LngLatBounds } from 'maplibre-gl'
import jsonata from '@tak-ps/jsonata';
import type Atlas from './atlas.ts';
import Subscription from '../base/subscription.ts';
import FeatureWriter from '../base/feature-writer.ts';
import { coordEach } from '@turf/meta'
import COT, { OriginMode } from '../base/cot.ts';
import FeatureOutbox, { OutboxState, isPendingFeature } from '../base/feature-outbox.ts';
import ContactManager from '../base/contact.ts';
import { camera, markerRange, type Correction } from '../components/util/video/camera.ts';
import { SEARCH_REACH, type SightedPoint } from '../components/util/video/marker-layout.ts';
import { markerLook } from '../components/util/video/marker-look.ts';
import type { LngLat, Telemetry } from '../components/util/video/klv.ts';
import TAKNotification, { NotificationType } from '../base/notification.ts';
import { WorkerMessageType } from '../utils/events.ts';
import { entityLink, entityLabel } from '../utils/core-entity.ts';
import type { MissionChangePropertyBody, MissionPendingEdits } from '../utils/events.ts';
import type { GeoJSONSourceDiff, LngLatLike } from 'maplibre-gl';
import { booleanWithin } from '@turf/boolean-within';
import { isEqual } from '@ver0/deep-equal';
import type { Polygon } from 'geojson';
import type { InputFeature, Feature, Contact } from '../types.ts';
import type {
    Feature as GeoJSONFeature,
    Geometry as GeoJSONGeometry,
} from 'geojson';
import * as Comlink from 'comlink';
import AtlasBreadcrumb from './atlas-breadcrumb.ts';

const STALE_OPACITY = 0.5;
/** How long the Data Sync markers asked for by a video are kept */
const VIEWABLE_MS = 5000;

type NestedArray = {
    path: string;
    count: number;
    paths: Array<NestedArray>;
}

/** A local Mission feature edit already drawn on the map whose IndexedDB write has not landed */
type MissionWrite = {
    mission: string;
    feature: Feature;
    // Settles once the write has landed or failed
    written: Promise<void>;
};

export default class AtlasDatabase {
    atlas: Atlas;

    cots: Map<string, COT>;

    // Archived feature ids as last seen from the server - used by
    // loadArchive() to prune features deleted remotely
    archiveIds: Set<string>;

    // While base features are hydrating, disallow loadArchive() from running to avoid
    // competing against a half-populated store
    hydrating?: Promise<void>;

    // Stores Active Mission if present
    mission?: string;

    static normalizePath(path: string): string {
        if (!path) return '/';
        if (!path.startsWith('/')) path = '/' + path;
        path = path.replace(/\/+/g, '/');
        if (path !== '/' && path.endsWith('/')) path = path.slice(0, -1);
        return path;
    }

    pendingCreate: Map<string, COT>;
    pendingUpdate: Map<string, COT>;
    pendingHidden: Set<string>;
    pendingUnhide: Set<string>;
    pendingDelete: Set<string>;

    // Vector ids of the render-only features currently on the map, per CoT
    derived: Map<string, Set<number>>;

    subscriptionPending: Map<string, string>;

    // Local Mission edits already drawn on the map whose IndexedDB write has
    // not landed, keyed by feature id - see missionPending()
    missionWrites: Map<string, MissionWrite>;
    // Mission features already taken off the map whose delete has not landed (UID, Mission Guid)
    missionRemoves: Map<string, string>;

    breadcrumb: AtlasBreadcrumb & Comlink.ProxyMarked;

    constructor(atlas: Atlas) {
        this.atlas = atlas;

        this.cots = new Map();
        this.archiveIds = new Set();

        this.pendingCreate = new Map();
        this.pendingUpdate = new Map();
        this.pendingUnhide = new Set();
        this.pendingHidden = new Set();
        this.pendingDelete = new Set();
        this.derived = new Map();

        this.subscriptionPending = new Map(); // UID, Mission Guid
        this.missionWrites = new Map();
        this.missionRemoves = new Map();

        this.breadcrumb = Comlink.proxy(new AtlasBreadcrumb(this));

        // A batched write is skipped once its COT has left (or been replaced in) memory
        FeatureWriter.isLive = (cot) => this.cots.get(cot.id) === cot;

        // The Deleted list is read from the API, so it refreshes once a delete lands there
        FeatureOutbox.onConfirmed = (id, state) => {
            if (state !== OutboxState.Delete) return;

            this.atlas.postMessage({
                type: WorkerMessageType.Feature_Archived_Removed
            });
        };
    }

    async makeActiveMission(guid? : string): Promise<void> {
        if (guid) {
            this.mission = guid;
        } else {
            this.mission = undefined;
        }
    }

    /**
     * Only Called by non-Mission CoTs, caller is responsible for creating Filters
     */
    async hide(id: string): Promise<void> {
        this.pendingHidden.add(id);
    }

    /**
     * Only Called by non-Mission CoTs, caller is responsible for removing Filters
     */
    async unhide(id: string): Promise<void> {
        this.pendingUnhide.add(id);
    }

    async init(): Promise<void> {
        COT.selfUid = this.atlas.profile.uid();

        this.hydrating = this.hydrate().catch((err) => {
            console.error('Failed to hydrate features from local database:', err);
        });

        await this.breadcrumb.load();
    }

    /**
     * Return a Set of coordinates within the given Map bounds
     * so that vertex snapping can take place when editing
     *
     * @param opts.missions - Mission GUIDs whose features should also contribute vertices
     */
    async snapping(
        bboxarr: [number, number][],
        opts: {
            missions?: string[]
        } = {}
    ): Promise<Set<[number, number]>> {
        const bounds = new LngLatBounds(bboxarr as [LngLatLike, LngLatLike]);
        const coords = new Set<[number, number]>();

        const collect = (geometry: Feature["geometry"]) => {
            coordEach(geometry, (coord) => {
                const min = coord.slice(0, 2) as [number, number];

                if (min[0] < -180 || min[0] > 180 || min[1] < -90 || min[1] > 90) {
                    return;
                }

                if (bounds.contains({ lng: min[0], lat: min[1] })) {
                    coords.add(min);
                }
            });
        };

        for (const cot of this.cots.values()) {
            collect(cot.geometry);
        }

        if (opts.missions && opts.missions.length) {
            const feats = await db.subscription_feature
                .where('mission')
                .anyOf(opts.missions)
                .filter((f) => !f.deleted)
                .toArray();

            for (const feat of feats) {
                collect(feat.geometry);
            }
        }

        return coords;
    }

    /**
     * Upsert the CoT's derived features and drop any it no longer produces.
     * A GeoJSON source add replaces an existing id, so no add/update split
     */
    private renderDerived(cot: COT, diff: GeoJSONSourceDiff): void {
        const current = new Set<number>();

        for (const feat of cot.as_derived()) {
            diff.add!.push(feat);
            current.add(Number(feat.id));
        }

        const previous = this.derived.get(cot.id);
        if (previous) {
            for (const id of previous) {
                if (!current.has(id)) diff.remove!.push(id);
            }
        }

        if (current.size) {
            this.derived.set(cot.id, current);
        } else {
            this.derived.delete(cot.id);
        }
    }

    private removeDerived(id: string, diff: GeoJSONSourceDiff): void {
        const previous = this.derived.get(id);
        if (!previous) return;

        for (const vectorId of previous) diff.remove!.push(vectorId);
        this.derived.delete(id);
    }

    /**
     * Generate a GeoJSONDiff on existing COT Features
     */
    async diff(): Promise<GeoJSONSourceDiff> {
        const now = +new Date();
        const diff: GeoJSONSourceDiff = {};
        diff.add = [];
        diff.remove = [];
        diff.update = [];
        const staleDelete = new Set<string>();

        const display_stale = this.displayStale();

        for (const cot of this.cots.values()) {
            // The user's own position is drawn by the GeolocateControl puck
            // rather than as a CoT marker on the map.
            if (cot.is_self) continue;

            const stale = new Date(cot.properties.stale).getTime();

            if (this.pendingHidden.has(String(cot.id))) {
                diff.remove.push(cot.vectorId())
                this.removeDerived(cot.id, diff);
                this.pendingHidden.delete(cot.id);
            } else if (!cot.properties.archived && AtlasDatabase.staleElapsed(display_stale, stale, now)) {
                diff.remove.push(cot.vectorId())
                this.removeDerived(cot.id, diff);
                staleDelete.add(cot.id);
            } else if (!cot.properties.archived) {
                if (now < stale && (cot.properties['icon-opacity'] !== 1 || cot.properties['marker-opacity'] !== 1)) {
                    cot.properties['icon-opacity'] = 1;
                    cot.properties['marker-opacity'] = 1;

                    if (!['Point', 'Polygon', 'LineString'].includes(cot.geometry.type)) continue;

                    const fresh = this.rendered(cot, now);
                    diff.update.push({
                        id: Number(fresh.id),
                        addOrUpdateProperties: Object.keys(fresh.properties).map((key) => {
                            return { key, value: fresh.properties ? fresh.properties[key] : '' }
                        }),
                        newGeometry: fresh.geometry
                    })
                    this.renderDerived(cot, diff);
                } else if (now > stale && (cot.properties['icon-opacity'] !== STALE_OPACITY || cot.properties['marker-opacity'] !== STALE_OPACITY)) {
                    cot.properties['icon-opacity'] = STALE_OPACITY;
                    cot.properties['marker-opacity'] = STALE_OPACITY;

                    if (!['Point', 'Polygon', 'LineString'].includes(cot.geometry.type)) continue;

                    const dimmed = this.rendered(cot, now);
                    diff.update.push({
                        id: Number(dimmed.id),
                        addOrUpdateProperties: Object.keys(dimmed.properties).map((key) => {
                            return { key, value: dimmed.properties ? dimmed.properties[key] : '' }
                        }),
                        newGeometry: dimmed.geometry
                    })
                    this.renderDerived(cot, diff);
                }
            }
        }

        for (const id of this.pendingUnhide.values()) {
            const cot = this.cots.get(id);
            if (!cot || cot.is_self) continue;

            const render = this.rendered(cot, now);
            diff.add.push(render);
            this.renderDerived(cot, diff);
        }

        this.pendingUnhide.clear();

        for (const cot of this.pendingCreate.values()) {
            if (cot.is_self || staleDelete.has(cot.id) || this.pendingDelete.has(cot.id)) continue;
            const render = this.rendered(cot, now);
            diff.add.push(render);
            this.renderDerived(cot, diff);
        }

        this.pendingCreate.clear();

        for (const cot of this.pendingUpdate.values()) {
            if (cot.is_self || staleDelete.has(cot.id) || this.pendingDelete.has(cot.id)) continue;

            const render = this.rendered(cot, now);

            diff.update.push({
                id: Number(render.id),
                addOrUpdateProperties: Object.keys(render.properties).map((key) => {
                    return { key, value: render.properties[key] }
                }),
                newGeometry: render.geometry
            })
            this.renderDerived(cot, diff);
        }

        this.pendingUpdate.clear();

        // Memory is the source of truth for the map - drop removed features
        // synchronously and let IndexedDB catch up off the render path
        const removed = new Set<string>(staleDelete);

        for (const id of this.pendingDelete) {
            const cot = this.cots.get(id);
            if (!cot) continue;

            diff.remove.push(cot.vectorId());
            this.removeDerived(id, diff);
            removed.add(id);
        }

        this.pendingDelete.clear();

        for (const id of removed) this.cots.delete(id);
        this.persistRemoval(removed);

        return diff;
    }

    /**
     * Delete removed features from IndexedDB without blocking the caller.
     * A feature re-created while the delete is queued is written back
     * afterwards so the offline cache matches memory.
     */
    persistRemoval(ids: Set<string>): void {
        if (!ids.size) return;

        const removal = (async () => {
            // A delete awaiting confirmation keeps its tombstone row
            await withDbRetry(() => db.feature.bulkDelete([...ids].filter((id) => !FeatureOutbox.isTombstone(id))));

            const revived: DBFeature[] = [];
            for (const id of ids) {
                const cot = this.cots.get(id);
                if (!cot || cot.origin.mode !== OriginMode.CONNECTION) continue;

                revived.push(FeatureOutbox.row(cot.as_feature()));
            }

            if (revived.length) {
                await withDbRetry(() => db.feature.bulkPut(revived));
            }
        })();

        removal.catch((err: unknown) => {
            console.error('Failed to persist feature removal', err);
        });
    }

    /**
     * Shapes have no marker to fade, so a stale one is dimmed through its own opacities
     */
    private rendered(cot: COT, now: number): ReturnType<COT['as_rendered']> {
        const feat = cot.as_rendered();

        if (
            cot.properties.archived
            || !['Polygon', 'LineString'].includes(cot.geometry.type)
            || now <= new Date(cot.properties.stale).getTime()
        ) return feat;

        for (const key of ['fill-opacity', 'stroke-opacity']) {
            const opacity = feat.properties[key];
            feat.properties[key] = (typeof opacity === 'number' ? opacity : 1) * STALE_OPACITY;
        }

        return feat;
    }

    /** Current display_stale setting from the in-memory profile cache */
    displayStale(): string {
        return String(this.atlas.profile.display_stale?.value || 'Immediate');
    }

    /**
     * Has a CoT's stale time exceeded the user's configured display window
     */
    static staleElapsed(display_stale: string, stale: number, now: number): boolean {
        return !['Never'].includes(display_stale) && (
            display_stale === 'Immediate'       && now > stale
            || display_stale === '10 Minutes'   && now > stale + 600000
            || display_stale === '30 Minutes'   && now > stale + 600000 * 3
            || display_stale === '1 Hour'       && now > stale + 600000 * 6
        );
    }

    /**
     * Full-state render of every visible CoT, for replacing the map source
     * contents wholesale via setData. diff() consumes its pending queues
     * even when the main thread fails to apply the result, so a lost diff
     * (or any doubt after an app resume) is recovered here; the queues are
     * cleared as the snapshot supersedes them.
     */
    async snapshot(): Promise<Array<GeoJSONFeature<GeoJSONGeometry, Record<string, unknown>>>> {
        const now = +new Date();
        const display_stale = this.displayStale();

        // Queue consumption and the cots iteration happen synchronously
        // (no awaits) so a feature added mid-snapshot can never be dropped
        // from both the snapshot and the next diff
        const deleted = new Set<string>(this.pendingDelete);
        const hidden = new Set<string>(this.pendingHidden);

        this.pendingCreate.clear();
        this.pendingUpdate.clear();
        this.pendingHidden.clear();
        this.pendingUnhide.clear();
        this.pendingDelete.clear();

        const features: Array<GeoJSONFeature<GeoJSONGeometry, Record<string, unknown>>> = [];

        this.derived.clear();

        for (const cot of this.cots.values()) {
            // The user's own position is drawn by the GeolocateControl puck
            // rather than as a CoT marker on the map.
            if (cot.is_self || deleted.has(cot.id) || hidden.has(cot.id)) continue;

            const stale = new Date(cot.properties.stale).getTime();

            if (!cot.properties.archived) {
                if (AtlasDatabase.staleElapsed(display_stale, stale, now)) {
                    deleted.add(cot.id);
                    continue;
                }

                const opacity = now < stale ? 1 : STALE_OPACITY;
                cot.properties['icon-opacity'] = opacity;
                cot.properties['marker-opacity'] = opacity;
            }

            features.push(this.rendered(cot, now));

            const derived = cot.as_derived();
            if (derived.length) {
                this.derived.set(cot.id, new Set(derived.map((feat) => Number(feat.id))));
                features.push(...derived);
            }
        }

        for (const id of deleted) this.cots.delete(id);
        this.persistRemoval(deleted);

        return features;
    }

    /**
     * Iterate over all CoTs and delete toTs that match the filter pattern
     * @param filter - JSONata filter expression to match CoTs against
     */
    async filterRemove(
        filter: string,
        opts: {
            mission?: boolean,
            skipNetwork?: boolean
        } = {}
    ): Promise<void> {
        const cots = await this.filter(filter, opts);

        const all = [];
        for (const cot of cots.values()) {
            all.push(this.remove(cot.id, {
                mission: opts.mission || false,
                skipNetwork: opts.skipNetwork
            }));
        }

        await Promise.allSettled(all);
    }

    /**
     * Iterate over cot messages and return list of CoTs that match filter pattern
     */
    async filter(
        filter: string,
        opts: {
            limit?: number;
            mission?: boolean,
        } = {}
    ): Promise<Set<COT>> {
        const cots: Set<COT> = new Set();
        const seen: Set<string> = new Set();

        const expression = jsonata(filter);

        for (const cot of this.cots.values()) {
            if (this.pendingDelete.has(cot.id)) continue;
            if (await expression.evaluate(cot.as_feature()) === true) {
                cots.add(cot);
                seen.add(cot.id);
            }
        }

        if (opts.mission) {
            for (const sub of await Subscription.localList({
                subscribed: true
            })) {
                const store = await Subscription.from(sub.guid, {
                    subscribed: true
                });

                if (!store) continue;

                for (const feat of await store.feature.list()) {
                    if (seen.has(feat.id)) continue;

                    if (await expression.evaluate(feat) === true) {
                        seen.add(feat.id);
                        cots.add(await COT.load(feat, {
                            mode: OriginMode.MISSION,
                            mode_id: sub.guid
                        }));
                    }
                }
            }
        }

        if (opts.limit !== undefined) {
            const subset: Set<COT> = new Set();
            for (const cot of cots.values()) {
                if (subset.size === opts.limit) break;
                subset.add(cot);
            }

            return subset;
        } else {
            return cots;
        }
    }

    /** Data Sync markers, kept a moment as a video asks for them twice a second */
    private viewable = new Map<string, { at: number; features: Feature[] }>();
    private viewableExpiry: ReturnType<typeof setTimeout> | undefined;

    /**
     * The points around what a video's camera sees: those on the map and
     * those of the given Data Syncs. Aircraft the map draws at their height are
     * left out, as they are not on the ground the camera model assumes
     */
    async inView(
        telemetry: Telemetry,
        aspect: number | undefined,
        missions: string[],
        correction?: Correction
    ): Promise<SightedPoint[]> {
        const project = camera(telemetry, aspect, correction);
        const inRange = markerRange(telemetry);
        if (!project || !inRange) return [];

        const seen = new Map<string, SightedPoint>();
        const consider = (
            id: string,
            path: string,
            feature: { geometry: Feature['geometry']; properties: Feature['properties'] },
            mission?: string
        ) => {
            const { geometry, properties } = feature;
            if (geometry.type !== 'Point' || seen.has(id)) return;
            if (COT.renderedElevation(feature) !== undefined) return;
            const point: LngLat = [geometry.coordinates[0], geometry.coordinates[1]];
            if (!inRange(point)) return;
            const at = project(point);
            if (!at || Math.max(Math.abs(at.x), Math.abs(at.y)) > SEARCH_REACH) return;
            seen.set(id, { id, callsign: properties.callsign || '', path, mission, point, ...markerLook(properties) });
        };

        for (const cot of this.cots.values()) {
            if (cot.is_self || this.pendingDelete.has(cot.id)) continue;
            consider(cot.id, cot.path || '/', cot);
        }

        clearTimeout(this.viewableExpiry);
        this.viewableExpiry = setTimeout(() => this.viewable.clear(), VIEWABLE_MS);
        for (const guid of this.viewable.keys()) {
            if (!missions.includes(guid)) this.viewable.delete(guid);
        }

        for (const guid of missions) {
            let cached = this.viewable.get(guid);
            if (!cached || Date.now() - cached.at > VIEWABLE_MS) {
                const sub = await Subscription.from(guid, { subscribed: true });
                cached = { at: Date.now(), features: sub ? await sub.feature.list() : [] };
                this.viewable.set(guid, cached);
            }
            for (const feat of cached.features) {
                consider(feat.id, feat.path || '/', feat, guid);
            }
        }

        return Array.from(seen.values());
    }

    /**
     * Find CoTs whose callsign or remarks contain the query, callsign matches first
     */
    async search(
        query: string,
        opts: {
            limit?: number;
            mission?: boolean,
        } = {}
    ): Promise<Set<COT>> {
        const needle = query.trim().toLowerCase();
        const byCallsign: Array<COT> = [];
        const byRemarks: Array<COT> = [];
        const seen: Set<string> = new Set();

        if (!needle) return new Set();

        const match = (props: Feature["properties"]): 'callsign' | 'remarks' | null => {
            if ((props.callsign || '').toLowerCase().includes(needle)) return 'callsign';
            if ((props.remarks || '').toLowerCase().includes(needle)) return 'remarks';
            return null;
        };

        const full = () => opts.limit !== undefined && byCallsign.length >= opts.limit;

        for (const cot of this.cots.values()) {
            if (full()) break;
            if (this.pendingDelete.has(cot.id)) continue;

            const hit = match(cot.properties);
            if (!hit) continue;

            seen.add(cot.id);

            if (hit === 'callsign') byCallsign.push(cot);
            else byRemarks.push(cot);
        }

        if (opts.mission && !full()) {
            for (const sub of await Subscription.localList({
                subscribed: true
            })) {
                if (full()) break;

                const store = await Subscription.from(sub.guid, {
                    subscribed: true
                });

                if (!store) continue;

                for (const feat of await store.feature.list()) {
                    if (full()) break;
                    if (seen.has(feat.id)) continue;

                    const hit = match(feat.properties);
                    if (!hit) continue;

                    seen.add(feat.id);

                    const cot = await COT.load(feat, {
                        mode: OriginMode.MISSION,
                        mode_id: sub.guid
                    });

                    if (hit === 'callsign') byCallsign.push(cot);
                    else byRemarks.push(cot);
                }
            }
        }

        const ranked = byCallsign.concat(byRemarks);

        return new Set(opts.limit === undefined ? ranked : ranked.slice(0, opts.limit));
    }

    async paths(store?: Map<string, COT>): Promise<Array<NestedArray>> {
        if (!store) store = this.cots;

        const paths = new Map<string, number>();
        for (const value of store.values()) {
            if (value.path && value.path !== '/' && value.properties.archived) {
                const normalized = AtlasDatabase.normalizePath(value.path);
                if (normalized === '/') continue;
                paths.set(normalized, (paths.get(normalized) || 0) + 1);
            }
        }

        return Array.from(paths.keys()).map((path) => {
            return {
                path: path,
                count: paths.get(path) || 0,
                paths: []
            } as NestedArray
        });
    }

    /**
     * Return CoTs touching a given polygon
     *
     * @param poly - GeoJSON Polygon to test CoTs against
     * @param opts.mission - If set, test features from the given Mission GUID instead of the CoT store
     */
    async touching(
        poly: Polygon,
        opts: {
            mission?: string
        } = {}
    ): Promise<Set<COT>> {
        const within: Set<COT> = new Set();

        if (opts.mission) {
            const sub = await db.subscription.get(opts.mission);
            if (!sub || !sub.subscribed) return within;

            const feats = await db.subscription_feature
                .where('mission')
                .equals(opts.mission)
                .filter((f) => !f.deleted)
                .toArray();

            for (const feat of feats) {
                const feature: Feature = {
                    id: feat.id,
                    type: 'Feature',
                    path: feat.path,
                    properties: feat.properties,
                    geometry: feat.geometry,
                };

                if (booleanWithin(feature, poly)) {
                    within.add(await COT.load(feature, {
                        mode: OriginMode.MISSION,
                        mode_id: opts.mission
                    }));
                }
            }

            return within;
        }

        for (const cot of this.cots.values()) {
            if (booleanWithin(cot.as_feature(), poly)) {
                within.add(cot)
            }
        }

        return within;
    }

    /**
     * Hydrate the in-memory store from the local Dexie feature database.
     *
     * Runs at startup instead of loadArchive() so that every feature the
     * client has previously persisted (archived and non-archived alike) is
     * rendered immediately without waiting on a network round-trip. This lets
     * CloudTAK restore its last-known state when refreshed offline or on a
     * degraded connection. The authoritative reconciliation against the
     * server still happens later via loadArchive() during the AtlasSync full
     * sync.
     */
    async hydrate(): Promise<void> {
        await FeatureOutbox.load();

        const features = await db.feature.toArray();

        for (const feat of features) {
            if (feat.deleted) continue;

            // Seed archiveIds so the subsequent loadArchive() can prune
            // features deleted on the server while this client was offline -
            // without this the cached copy would linger until a later sync.
            if (feat.properties.archived && !isPendingFeature(feat)) {
                this.archiveIds.add(String(feat.id));
            }

            await this.add({
                ...feat,
                type: 'Feature'
            } as InputFeature, {
                skipSave: true,
                skipBroadcast: true,
                // The feature already lives in db.feature and is a
                // CONNECTION-origin profile feature, so avoid the redundant
                // write-back and the per-feature mission-store scan.
                skipDatabase: true,
                skipMissionLookup: true
            });
        }

        this.atlas.postMessage({
            type: WorkerMessageType.Feature_Archived_Added,
        });
    }

    /**
     * Load Archived CoTs
     *
     * Reconciles the local store against the server's archive: features are
     * added/updated idempotently and archived features that were previously
     * loaded from the server but no longer exist there (deleted by another
     * client, possibly while this client was disconnected) are removed
     * locally. Only ids in `archiveIds` (seen from the server on a prior
     * load) are prune candidates, so a freshly drawn feature whose PUT is
     * still in flight is never removed.
     */
    async loadArchive(): Promise<void> {
        // Wait for the local hydrate to finish first so we never reconcile
        // against a half-populated store or resurrect a feature the server
        // deleted (hydrate seeds archiveIds; this prunes against it).
        if (this.hydrating) await this.hydrating;

        const { data: archive, error } = await server.GET('/api/profile/feature', {
            params: {
                query: {
                    format: 'geojson',
                    deleted: false,
                    download: false,
                    limit: 1000,
                    sort: 'id',
                    page: 0,
                    order: 'asc'
                }
            },
            headers: bearer(this.atlas.token)
        });

        if (error) throw new Error(error.message);

        const serverIds = new Set<string>(archive.items.map((f) => String(f.id)));

        // An unconfirmed local change outranks the server copy until it is pushed
        for (const a of archive.items) {
            if (FeatureOutbox.isPending(String(a.id))) continue;

            await this.add(a, {
                skipSave: true,
                skipBroadcast: true
            });
        }

        for (const id of this.archiveIds) {
            if (serverIds.has(id) || FeatureOutbox.isPending(id)) continue;

            const cot = this.cots.get(id);
            if (!cot || !cot.properties.archived || cot.origin.mode !== OriginMode.CONNECTION) continue;

            await this.remove(id, { skipNetwork: true });
        }

        this.archiveIds = serverIds;

        this.atlas.postMessage({
            type: WorkerMessageType.Feature_Archived_Added,
        });
    }

    /**
     * Persist features whose IndexedDB write was skipped while the database
     * was suspended (app backgrounded on native). Returns the number written.
     */
    async flushDeferred(): Promise<number> {
        const rows: DBFeature[] = [];

        for (const id of takeDeferredFeatureIds()) {
            const cot = this.cots.get(id);
            if (!cot || cot.origin.mode !== OriginMode.CONNECTION) continue;

            rows.push(FeatureOutbox.row(cot.as_feature()));
        }

        if (rows.length) {
            await withDbRetry(() => db.feature.bulkPut(rows));
        }

        if (rows.some(isPendingFeature)) void FeatureOutbox.push();

        return rows.length;
    }

    /**
     * Remove a given CoT from the store
     *
     * @param id - UID of the CoT to remove
     * @param opts - Options
     * @param opts.mission      - If true, search Mission Stores for the CoT
     * @param opts.skipNetwork  - If an archived CoT, don't delete from the server
     */
    async remove(
        id: string,
        opts: {
            mission?: boolean,
            skipNetwork?: boolean,
            /** The removal mirrors server state and must not discard an unconfirmed local edit */
            keepPending?: boolean
        } = {
            mission: false,
            skipNetwork: false
        }
    ): Promise<void> {
        const cot = await this.get(id, {
            mission: opts.mission
        });

        // TODO Throw an error?
        if (!cot) {
            console.warn(`Cannot remove CoT ${id} as it does not exist in the store`);
            return;
        }

        // The server copy was deleted before the local edit reached it - the edit is resubmitted
        if (opts.keepPending && FeatureOutbox.isPending(id) && !FeatureOutbox.isTombstone(id)) {
            return;
        }

        // Take the feature off the map before the IndexedDB work below
        if (cot.origin.mode === OriginMode.CONNECTION) {
            this.pendingDelete.add(id);

            this.atlas.postMessage({
                type: WorkerMessageType.Feature_Render
            });
        } else if (cot.origin.mode === OriginMode.MISSION && cot.origin.mode_id) {
            this.missionRemoves.set(cot.id, cot.origin.mode_id);

            this.atlas.postMessage({
                type: WorkerMessageType.Mission_Render_Feature,
                body: {
                    guid: cot.origin.mode_id,
                    remove: cot.id
                }
            });
        }

        // A deleted CoT takes its breadcrumb trail & history points with it.
        // The feature is already off the map, so a failure here must not
        // abandon the delete itself
        try {
            if (await db.breadcrumb.get(AtlasBreadcrumb.trackId(cot.id))) {
                await this.breadcrumb.remove(cot.id);
            }
        } catch (err) {
            console.error(`Failed to remove breadcrumb trail for ${cot.id}`, err);
        }

        if (cot.origin.mode === OriginMode.CONNECTION) {
            if (cot.properties.archived) {
                if (opts.skipNetwork) {
                    FeatureOutbox.discard(id);

                    this.atlas.postMessage({
                        type: WorkerMessageType.Feature_Archived_Removed
                    });
                } else {
                    await FeatureOutbox.tombstone(cot.as_feature({ clone: true }));
                }
            }
        } else if (cot.origin.mode === OriginMode.MISSION && cot.origin.mode_id) {
            const guid = cot.origin.mode_id;

            try {
                const subscription = await Subscription.from(guid, {
                    subscribed: true
                });

                if (!subscription) throw new Error('Could not delete as Mission Subscription does not exist');

                // A delete that ran before the drop's write landed would be undone by it
                await this.missionWrites.get(cot.id)?.written;

                await subscription.feature.delete(this.atlas, cot.id, {
                    skipNetwork: opts.skipNetwork
                });
            } finally {
                if (this.missionRemoves.get(cot.id) === guid) this.missionRemoves.delete(cot.id);

                // Repaint from IndexedDB - this also puts the feature back if the delete failed
                this.atlas.postMessage({
                    type: WorkerMessageType.Mission_Change_Feature,
                    body: { guid }
                });
            }
        }
    }

    /**
     * Empty the store
     *
     * @param opts - Options
     * @param opts.ignoreArchived   - Don't delete archived features
     * @param opts.skipNetwork      - Don't delete archived features from the server
     */
    async clear(opts = {
        ignoreArchived: false,
        skipNetwork: false
    }): Promise<void> {
        for (const feat of this.cots.values()) {
            if (opts.ignoreArchived && feat.properties.archived) {
                continue;
            }

            this.remove(feat.id, {
                skipNetwork: opts.skipNetwork
            });
        }
    }

    /**
     * The profile-saved plain copy of a feature, which its Mission copy replaces
     */
    private plainCopy(uid: string): COT | undefined {
        const cot = this.cots.get(uid);
        if (!cot || !cot.savable || this.pendingDelete.has(uid)) return;
        return cot;
    }

    /**
     * Move a feature that was filed as a plain CoT into the Mission it belongs to
     *
     * @returns true if a plain copy was moved
     */
    private async adoptMissionFeature(guid: string, uid: string): Promise<boolean> {
        const cot = this.plainCopy(uid);
        if (!cot) return false;

        const sub = await Subscription.from(guid, {
            subscribed: true
        });
        if (!sub) return false;

        this.subscriptionPending.delete(uid);

        await sub.feature.update(this.atlas, cot, {
            skipNetwork: true
        });

        await this.remove(uid);

        return true;
    }

    /**
     * Drop the plain copies of every feature held in the given Mission's store
     */
    async adoptMissionFeatures(guid: string): Promise<void> {
        if (this.hydrating) await this.hydrating;

        const uids = await db.subscription_feature
            .where('mission')
            .equals(guid)
            .primaryKeys();

        for (const uid of uids) {
            if (this.plainCopy(uid)) await this.remove(uid);
        }
    }

    /**
     * Called everytime a Mission Task message is received
     *
     * @param task - GeoJSON Feature representing the Mission Task
     */
    async subChange(task: Feature): Promise<void> {
        if (task.properties.type === 't-x-m-c' && task.properties.mission && task.properties.mission.missionChanges) {
            const guid = task.properties.mission.guid;
            let updateGuid;
            let doMissionRefresh = false;

            // Registered before any await so a CoT racing this notice is filed in its Mission
            if (guid) {
                for (const change of task.properties.mission.missionChanges) {
                    if (change.type === 'ADD_CONTENT' && change.contentUid) {
                        this.subscriptionPending.set(change.contentUid, guid);
                    }
                }
            }

            for (const change of task.properties.mission.missionChanges) {
                if (!guid) {
                    console.error(`Cannot add ${change.contentUid} to ${JSON.stringify(task.properties.mission)} as no guid was included`);
                    continue;
                }

                await db.subscription_changes.put({
                    serverTime: new Date().toISOString(),
                    ...change,
                    mission: guid,
                } as DBSubscriptionChanges);

                if (change.contentResource) {
                    doMissionRefresh = true;
                }

                if (change.type === 'ADD_CONTENT') {
                    if (change.contentUid && await this.adoptMissionFeature(guid, change.contentUid)) {
                        updateGuid = guid;
                    }
                } else if (change.type === 'REMOVE_CONTENT') {
                    if (change.contentUid) this.subscriptionPending.delete(change.contentUid);

                    const sub = await Subscription.from(guid, {
                        subscribed: true
                    });
                    if (!sub) {
                        console.error(`Cannot remove ${change.contentUid} from ${guid} as it's not in memory`);
                        continue;
                    }

                    if (!change.contentUid) continue;

                    await sub.feature.delete(this.atlas, change.contentUid, {
                        // This is critical to ensure a recursive loop of doesn't occur
                        skipNetwork: true
                    });

                    if (this.plainCopy(change.contentUid)) {
                        await this.remove(change.contentUid);
                    }

                    updateGuid = guid;
                }
            }

            if (doMissionRefresh && guid) {
                const sub = await Subscription.from(guid, {
                    subscribed: true
                });

                if (sub) {
                    await sub.fetch();
                }
            }

            if (updateGuid) {
                this.atlas.postMessage({
                    type: WorkerMessageType.Mission_Change_Feature,
                    body: {
                        guid: updateGuid
                    }
                });
            }
        } else if (task.properties.type === 't-x-m-c-l' && task.properties.mission && task.properties.mission.guid) {
            const sub = await Subscription.from(task.properties.mission.guid, {
                subscribed: true
            });

            if (!sub) {
                console.error(`Cannot refresh ${task.properties.mission.guid} logs as it is not subscribed`);
                return;
            }

            await sub.log.refresh();
        } else if (task.properties.type === 't-x-m-c-p' && task.properties.mission && task.properties.mission.guid) {
            // TAK Server 5.9+ Mission Property (key/value) changes. These aren't mission
            // content, so nothing is stored or refreshed here - the change is broadcast
            // for plugins. `changes` can be empty if the CoT carried no MissionProperty,
            // in which case listeners should re-fetch the mission's properties.
            const changes: MissionChangePropertyBody['changes'] = [];
            for (const change of task.properties.mission.missionChanges || []) {
                // `missionProperty` comes from node-cot >= 14.53.1; read it through a narrow
                // type until api/derived-types.d.ts is next regenerated
                const prop = (change as { missionProperty?: { key: string; value: string } }).missionProperty;
                if (!prop) continue;
                changes.push({
                    type: change.type,
                    key: prop.key,
                    value: prop.value,
                    creatorUid: change.creatorUid,
                    timestamp: change.timestamp,
                });
            }

            this.atlas.postMessage({
                type: WorkerMessageType.Mission_Change_Property,
                body: {
                    guid: task.properties.mission.guid,
                    name: task.properties.mission.name,
                    changes
                } satisfies MissionChangePropertyBody
            });
        } else if (task.properties.type === 't-x-m-r' && task.properties.mission && task.properties.mission.guid) {
            const sub = await Subscription.from(task.properties.mission.guid);

            if (!sub) {
                console.error(`Cannot refresh the role for ${task.properties.mission.guid} as it is not known locally`);
                return;
            }

            await sub.refreshRole({ announce: true });
        } else if (task.properties.type === 't-x-m-c-m' && task.properties.mission && task.properties.mission.guid) {
            const sub = await Subscription.from(task.properties.mission.guid, {
                subscribed: true
            });

            if (!sub) {
                console.error(`Cannot refresh ${task.properties.mission.guid} logs as it is not subscribed`);
                return;
            }

            await sub.fetch();
        } else {
            console.warn('Unknown Mission Task', JSON.stringify(task));
        }
    }

    /**
     * Add or Update a CoT GeoJSON to the store and modify props to meet MapLibre style requirements
     *
     * @param feat - GeoJSON Feature to create/update in Store
     *
     * @param opts - Optional Options
     * @param opts.skipSave - Don't save the COT to the Profile Feature Database
     * @param opts.skipBroadcast - Don't broadcast the COT on the internal message bus to the UI
     * @param opts.authored - If the COT is authored, append creator information if the CoT is new & potentially add it to a mission
     * @param opts.render - Defaults to true. When false, suppress the Mission_Change_Feature notification that reloads & re-renders the mission overlay. Callers adding many features to a mission at once (eg. a lasso import) should pass false and trigger a single loadMission() when finished.
     * @param opts.skipDatabase - Don't persist a newly created COT back to the Dexie feature table. Used when the feature already originates from that table (eg. startup hydrate) so we avoid a redundant IndexedDB write per feature.
     * @param opts.skipMissionLookup - Don't scan subscribed mission stores when checking for an existing COT. Used when the caller knows the feature is a CONNECTION-origin profile feature (eg. startup hydrate) or was just created with a fresh id (eg. a dropped point), so we avoid an IndexedDB mission read the drop would otherwise wait on.
     */
    async add(
        feature: InputFeature,
        opts?: {
            skipSave?: boolean;
            skipBroadcast?: boolean;
            authored?: boolean,
            render?: boolean,
            skipDatabase?: boolean,
            skipMissionLookup?: boolean,
        }
    ): Promise<COT | void> {
        if (!opts) opts = {};

        feature.properties.id = feature.id;

        const feat = feature as Feature;

        let exists = await this.get(feat.properties.id, {
            mission: opts.skipMissionLookup !== true
        });

        // A plain copy on its way off the map no longer answers for its Mission copy
        if (exists && opts.skipMissionLookup !== true && this.pendingDelete.has(exists.id)) {
            exists = await this.missionCopy(exists.id) || exists;
        }

        if (opts.authored && !exists) {
            feat.properties.creator = await this.atlas.profile.creator();
        }

        if (
            !exists && (
                (this.mission && opts.authored) // Authored CoT and we have an active Mission
                || (
                    feat.origin && feat.origin.mode === "Mission"
                    && feat.origin.mode_id
                )
                || this.subscriptionPending.get(feat.id)
            )
            || exists && (
                exists.origin.mode === OriginMode.MISSION
                && exists.origin.mode_id
            )
        ) {
            const pendingGuid = this.subscriptionPending.get(feat.id);
            this.subscriptionPending.delete(feat.id);

            // The feature's own mission must win over the Active Mission -
            // otherwise updates to features in other subscribed missions get
            // refiled (and, if authored, re-published) into the Active Mission
            const mission_guid =
                pendingGuid // A Mission Change event told us which mission this belongs to
                || feat.origin?.mode_id // The feature carries an explicit Mission Origin
                || (exists && exists.origin.mode === OriginMode.MISSION ? exists.origin.mode_id : undefined) // Already filed in a Mission store
                || this.mission; // An authored feature destined for the Active Mission

            if (!mission_guid) {
                throw new Error(`Cannot add ${feat.id} to a mission as no mission GUID was found - Please report this error`);
            }

            if (!exists) {
                exists = await COT.load(feat, {
                    mode: OriginMode.MISSION,
                    mode_id: mission_guid
                }, {
                    // Destination is a Data Sync - the feature lives in the
                    // mission, so never submit it to the profile feature API.
                    skipSave: true
                });
            } else {
                await exists.update({
                    path: feat.path,
                    properties: feat.properties,
                    geometry: feat.geometry
                }, { skipSave: true })
            }

            const cot = exists;

            // A local edit is drawn before it is written - keep it findable
            // by id until the write lands so it is clickable in the meantime
            let landed = (): void => undefined;
            let tracked: MissionWrite | undefined;
            if (opts.authored) {
                tracked = {
                    mission: mission_guid,
                    feature: cot.as_feature({ clone: true }),
                    written: new Promise<void>((resolve) => { landed = resolve; })
                };

                this.missionWrites.set(cot.id, tracked);
            }

            // Draw a local edit from memory before any IndexedDB round trip -
            // the reads and writes below can queue behind CoT persistence for seconds
            const optimistic = tracked !== undefined && opts.render !== false;
            if (tracked && optimistic) {
                this.atlas.postMessage({
                    type: WorkerMessageType.Mission_Render_Feature,
                    body: {
                        guid: mission_guid,
                        add: tracked.feature
                    }
                });
            }

            try {
                const sub = await Subscription.from(mission_guid, {
                    subscribed: true
                });

                if (!sub) {
                    throw new Error(`Cannot add ${feat.id} to mission ${mission_guid} as it is not loaded`);
                }

                await sub.feature.update(this.atlas, cot, {
                    skipNetwork: !opts.authored
                });
            } catch (err) {
                // Repaint from IndexedDB so the edit drawn above does not linger unsaved
                if (optimistic) {
                    this.atlas.postMessage({
                        type: WorkerMessageType.Mission_Change_Feature,
                        body: { guid: mission_guid }
                    });
                }

                throw err;
            } finally {
                landed();

                // A later edit of the same feature tracks its own write
                if (tracked && this.missionWrites.get(cot.id) === tracked) {
                    this.missionWrites.delete(cot.id);
                }
            }

            if (opts.render !== false) {
                this.atlas.postMessage({
                    type: WorkerMessageType.Mission_Change_Feature,
                    body: {
                        guid: mission_guid
                    }
                });
            }

            await this.breadcrumb.update(exists);

            return exists;
        } else {
            // Server state (archive loads, sync events) never overwrites a
            // local change that has not been confirmed by the API yet. The
            // startup hydrate also passes skipSave but is local state (skipDatabase).
            if (opts.skipSave && opts.skipDatabase !== true && FeatureOutbox.isPending(feat.id)) {
                return FeatureOutbox.isTombstone(feat.id) ? undefined : exists;
            }

            if (exists) {
                const existing = exists;
                const geometryMoved = opts.authored === true
                    && !!feat.geometry
                    && !isEqual(existing.geometry, feat.geometry);

                await existing.update({
                    path: feat.path,
                    properties: feat.properties,
                    geometry: feat.geometry
                }, {
                    skipSave: opts.skipSave,
                    // Queue the render as soon as memory is current rather than
                    // after the IndexedDB write, which can lag by seconds after
                    // a resume. Skip a not-yet-flushed pending-create COT
                    // (mutated in place) to avoid a duplicate add+update in one diff.
                    onApplied: (changed) => {
                        if (changed && !this.pendingCreate.has(existing.id)) {
                            this.pendingUpdate.set(existing.id, existing);
                        }

                        // Draw a local edit before it is persisted
                        if (changed && opts.authored) {
                            this.atlas.postMessage({
                                type: WorkerMessageType.Feature_Render
                            });
                        }
                    }
                });

                if (geometryMoved) {
                    await this.syncCoreEntityGeometry(exists);
                }

                if (exists.is_self) {
                    const remarks = this.atlas.profile.profile_remarks?.value;
                    const callsign = this.atlas.profile.profile_callsign?.value;

                    if (
                        (remarks !== undefined && exists.properties.remarks !== remarks)
                        || (callsign !== undefined && exists.properties.callsign !== callsign)
                    ) {
                        await this.atlas.profile.update({
                            tak_callsign: exists.properties.callsign,
                            tak_remarks: exists.properties.remarks
                        });
                    }
                }
            } else {
                // Don't add already-stale CoTs to the map
                if (!feat.properties.archived) {
                    const stale = new Date(feat.properties.stale).getTime();
                    if (AtlasDatabase.staleElapsed(this.displayStale(), stale, Date.now())) {
                        return;
                    }
                }

                exists = await COT.load(feat, {
                    mode: OriginMode.CONNECTION
                }, opts);

                this.pendingCreate.set(exists.id, exists);
                this.cots.set(exists.id, exists);

                // Draw a local edit before it is persisted - the outbox write
                // below can queue behind CoT persistence
                if (opts.authored) {
                    this.atlas.postMessage({
                        type: WorkerMessageType.Feature_Render
                    });
                }

                const created = exists;
                if (opts.skipDatabase !== true) {
                    const save = opts.skipSave !== true && created.savable;

                    // Backgrounded on native: keep it in memory, persist on resume
                    if (isDatabaseSuspended()) {
                        deferFeaturePersist(created.id);
                        if (save) FeatureOutbox.deferQueue(created.id);
                    } else if (save) {
                        await created.save();
                    } else {
                        FeatureWriter.queue(created);
                    }
                }

                if (opts.skipBroadcast !== true && exists.properties.archived) {
                    this.atlas.postMessage({
                        type: WorkerMessageType.Feature_Archived_Added,
                    });
                }

                if (opts.authored) {
                    await this.syncCoreEntityGeometry(exists);
                }
            }

            if (exists.is_skittle) {
                if (!exists.properties.group) {
                    throw new Error('Contact Marker must have group property');
                }

                const entry = await ContactManager.from(exists.id);

                if (!entry) {
                    const contact: Contact = {
                        uid: exists.id,
                        notes: '',
                        filterGroups: null,
                        callsign: exists.properties.callsign,
                        team: exists.properties.group.name,
                        role: exists.properties.group.role,
                        takv: ''
                    }

                    await ContactManager.put(contact);

                    if (this.atlas.profile.uid() !== exists.id) {
                        await TAKNotification.create(
                            NotificationType.Contact,
                            'Online Contact',
                            `${exists.properties.callsign} is now Online`,
                            `/cot/${exists.id}`,
                            false
                        );
                    }
                }
            }

            await this.breadcrumb.update(exists);

            return exists;
        }
    }

    /**
     * PATCH a locally moved Core Entity marker back to the Entity API - a
     * failure is reverted on clients by the next Entity rebroadcast
     */
    private async syncCoreEntityGeometry(cot: COT): Promise<void> {
        const entity = entityLink(cot.properties.links);

        if (!entity) return;
        if (cot.geometry.type !== 'Point') return;

        const geometry = {
            type: 'Point' as const,
            coordinates: cot.geometry.coordinates.slice(0, 2)
        };

        try {
            const { error } = entity.kind === 'device'
                ? await server.PATCH('/api/core/device/{:device}', {
                    params: { path: { ':device': entity.id } },
                    headers: bearer(this.atlas.token),
                    body: { geometry }
                })
                : await server.PATCH('/api/core/event/{:event}', {
                    params: { path: { ':event': entity.id } },
                    headers: bearer(this.atlas.token),
                    body: { geometry }
                });

            if (error) throw new Error(error.message);
        } catch (err) {
            console.error(`Failed to sync Core ${entityLabel(entity)} geometry for ${cot.id}:`, err);
        }
    }

    /**
     * Batch variant of add() for importing many features at once (eg. a GeoJSON
     * or lasso import). Runs the entire loop inside the worker so the caller
     * pays a single Comlink round-trip instead of one per feature, and returns
     * nothing so no COTs are serialized back across the worker boundary.
     */
    async addAll(
        features: InputFeature[],
        opts?: {
            skipSave?: boolean;
            skipBroadcast?: boolean;
            authored?: boolean;
            render?: boolean;
        }
    ): Promise<void> {
        for (const feature of features) {
            await this.add(feature, opts);
        }
    }

    /**
     * Local edits to a Mission that are drawn on its overlay but not yet in
     * IndexedDB - a full overlay render layers these over the stored features
     * so it never undoes an optimistic render
     */
    missionPending(guid: string): MissionPendingEdits {
        const pending: MissionPendingEdits = { add: [], remove: [] };

        for (const write of this.missionWrites.values()) {
            if (write.mission === guid) pending.add.push(write.feature);
        }

        for (const [id, mission] of this.missionRemoves) {
            if (mission === guid) pending.remove.push(id);
        }

        return pending;
    }

    /**
     * Return a CoT by ID if it exists
     *
     * @param id - ID of the CoT to return
     * @param opts - Options
     * @param opts.mission - If true, search Mission Stores for the CoT
     */
    async get(
        id: string,
        opts: {
            mission?: boolean,
        } = {
            mission: false
        }
    ): Promise<COT | undefined> {
        if (!id) throw new Error('Cannot get marker without an ID');

        if (!opts) opts = {};

        const cot = this.cots.get(id);

        if (cot) {
            return cot;
        }

        if (opts.mission) return await this.missionCopy(id);

        return;
    }

    /**
     * Returns the CoT from the Mission Stores given the ID
     */
    private async missionCopy(id: string): Promise<COT | undefined> {
        // A Mission edit drawn on the map whose write has not landed yet
        const writing = this.missionWrites.get(id);
        if (writing) {
            return await COT.load(structuredClone(writing.feature), {
                mode: OriginMode.MISSION,
                mode_id: writing.mission
            });
        }

        // subscription_feature is keyed on the feature id, so resolve the
        // owning mission with two indexed gets rather than iterating every
        // subscribed mission's store
        const feat = await db.subscription_feature.get(id);

        if (!feat || feat.deleted) return;

        const sub = await db.subscription.get(feat.mission);

        if (!sub || !sub.subscribed) return;

        return await COT.load({
            id: feat.id,
            type: 'Feature',
            path: feat.path,
            properties: feat.properties,
            geometry: feat.geometry,
        }, {
            mode: OriginMode.MISSION,
            mode_id: feat.mission
        });
    }

    /**
     * Returns if the CoT is present in the store given the ID
     */
    has(id: string): boolean {
        return this.cots.has(id);
    }

    pathFeatures(path?: string, store?: Map<string, COT>): Set<COT> {
        if (!store) store = this.cots;

        const normalizedPath = path ? AtlasDatabase.normalizePath(path) : undefined;
        const feats: Set<COT> = new Set();

        for (const value of store.values()) {
            if (normalizedPath && value.properties.archived) {
                const valuePath = AtlasDatabase.normalizePath(value.path);
                if (valuePath === normalizedPath) feats.add(value);
            } else if (!normalizedPath && value.properties.archived) {
                feats.add(value);
            }
        }

        return feats;
    }
}
