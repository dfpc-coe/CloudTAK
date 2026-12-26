import path from 'node:path';
import Err from '@openaddresses/batch-error';
import { GenericListOrder } from '@openaddresses/batch-generic';
import { sql, eq, inArray } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import type Config from '../config.js';
import S3 from '../aws/s3.js';
import { ProfileOverlay } from '../schema.js';
import type { Basemap } from '../schema.js';
import TAKServerControl, { profileUid } from './takserver.js';
import type { Db } from '../models/utils.js';
import { canReadScoped } from '../access.js';
import type { Requester } from '../access.js';

export type ProfileOverlayRow = InferSelectModel<typeof ProfileOverlay>;
export type BasemapRow = InferSelectModel<typeof Basemap>;

export type ProfileOverlayPatch = {
    pos?: number;
    name?: string;
    active?: boolean;
    frequency?: number | null;
    iconset?: string | null;
    type?: string;
    opacity?: number;
    visible?: boolean;
    url?: string;
    mode_id?: string;
    parent?: number | null;
    styles?: Array<unknown>;
    args?: Record<string, string | string[]>;
};

export type ProfileOverlayInput = ProfileOverlayPatch & {
    name: string;
    mode: string;
    url: string;
    /** Mission password - only used when subscribing, never persisted */
    token?: string;
};

export type ResolvedOverlay = {
    overlay: ProfileOverlayRow;
    basemap?: BasemapRow;
};

export const DUPLICATE_CONSTRAINT = 'duplicate key value violates unique constraint';

/**
 * Profile Overlays are the per-user layer list: basemaps, hosted assets, data layers & mission subscriptions.
 *
 * Rules enforced here rather than in routes:
 * - Overlays are unique per (username, url); creating an existing url patches it in place
 * - A user has at most one `basemap` mode overlay
 * - Only `mission` overlays can be `active`, and at most one is active at a time
 * - `profile` mode urls are persisted as pathnames
 * - Mission overlays own a TAK Server subscription which is created & torn down with the overlay
 * - An overlay may have a `parent` overlay, one level deep; children are deleted with their parent
 */
export default class ProfileOverlayControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    static normalizeUrl(mode: string, url: string): string {
        if (mode === 'profile' && url.startsWith('http')) return new URL(url).pathname;
        return url;
    }

    /** Style layer ids are scoped to the overlay so two overlays can share a stylesheet on one map */
    static normalizeStyles(id: number, styles: Array<unknown>): Array<unknown> {
        const prefix = `${id}-`;

        return styles.map((layer) => {
            const l = { ...(layer as Record<string, unknown>) };
            if (typeof l.id === 'string' && !l.id.startsWith(prefix)) l.id = `${prefix}${l.id}`;
            if (l.type !== 'background') l.source = String(id);
            return l;
        });
    }

    /** Asset name backing a `profile` or `data` overlay - the url is `/.../<name>.pmtiles/tile` */
    static assetName(overlay: Pick<ProfileOverlayRow, 'url'>): string {
        return path.parse(overlay.url.replace(/\/tile$/, '')).name;
    }

    async from(username: string, id: number): Promise<ProfileOverlayRow> {
        const overlay = await this.config.models.ProfileOverlay.from(id);
        if (overlay.username !== username) throw new Err(403, null, 'Cannot access another\'s overlay');
        return overlay;
    }

    async byUrl(username: string, url: string): Promise<ProfileOverlayRow | undefined> {
        const list = await this.config.models.ProfileOverlay.list({
            limit: 1,
            where: sql`
                username = ${username}
                AND url = ${url}
            `,
        });

        return list.items[0];
    }

    async mission(username: string, guid: string): Promise<ProfileOverlayRow | null> {
        const list = await this.config.models.ProfileOverlay.list({
            limit: 1,
            where: sql`
                username = ${username}
                AND mode = 'mission'
                AND mode_id = ${guid}
            `,
        });

        return list.items[0] || null;
    }

    async missions(username: string): Promise<Array<ProfileOverlayRow>> {
        const list = await this.config.models.ProfileOverlay.list({
            limit: Number.MAX_SAFE_INTEGER,
            where: sql`
                username = ${username}
                AND mode = 'mission'
            `,
        });

        return list.items;
    }

    /** Mission request options (guid + stored subscription token) for TAK API calls */
    async subscription(username: string, guid: string): Promise<{ guid: string; token?: string }> {
        const overlay = await this.mission(username, guid);
        return { guid, token: overlay?.token || undefined };
    }

    /** Next stack position for a user: new overlays always land on top of the ordinary overlays */
    private async nextPos(username: string): Promise<number> {
        const top = await this.config.models.ProfileOverlay.list({
            limit: 1,
            sort: 'pos',
            order: GenericListOrder.DESC,
            where: sql`
                username = ${username}
                AND mode != 'basemap'
            `,
        });

        return (top.items[0]?.pos ?? -1) + 1;
    }

    private async ensureSingleBasemap(username: string, mode: string, excludeId?: number): Promise<void> {
        if (mode !== 'basemap') return;

        const count = await this.config.models.ProfileOverlay.count({
            where: sql`
                username = ${username}
                AND mode = 'basemap'
                AND id != ${excludeId ?? -1}
            `,
        });

        if (count > 0) {
            throw new Err(400, null, 'A basemap overlay already exists - only a single basemap is allowed');
        }
    }

    private async activate(username: string, mode: string, excludeId?: number): Promise<void> {
        if (mode !== 'mission') throw new Err(400, null, 'Only mission overlays can be made active');

        await this.config.pg.update(ProfileOverlay)
            .set({ active: false })
            .where(sql`
                username = ${username}
                AND active
                AND id != ${excludeId ?? -1}
            `);
    }

    async children(username: string, id: number): Promise<Array<ProfileOverlayRow>> {
        const list = await this.config.models.ProfileOverlay.list({
            limit: Number.MAX_SAFE_INTEGER,
            where: sql`
                username = ${username}
                AND parent = ${id}
            `,
        });

        return list.items;
    }

    private async ensureParent(username: string, mode: string, parent: number, id?: number): Promise<void> {
        if (mode === 'basemap' || mode === 'mission') {
            throw new Err(400, null, `Overlays with mode "${mode}" cannot have a parent`);
        }

        if (parent === id) throw new Err(400, null, 'Overlay cannot be its own parent');

        const row = await this.from(username, parent);

        if (row.mode === 'basemap') throw new Err(400, null, 'A basemap overlay cannot be a parent');
        if (row.parent !== null) throw new Err(400, null, 'Parent overlay is itself a child - overlays nest a single level');

        if (id !== undefined && (await this.children(username, id)).length) {
            throw new Err(400, null, 'Overlay has children - overlays nest a single level');
        }
    }

    /** The Basemap behind a `basemap` or `overlay` mode overlay - an overlay can only point at a Basemap its user can read */
    async basemap(user: Requester, overlay: { mode: string; mode_id?: string | null }) {
        if ((overlay.mode !== 'basemap' && overlay.mode !== 'overlay') || !overlay.mode_id) return undefined;

        const basemap = await this.config.models.Basemap.from(parseInt(overlay.mode_id));

        if (!canReadScoped(user, basemap)) {
            throw new Err(400, null, 'You don\'t have permission to access this resource');
        }

        return basemap;
    }

    /** Create an overlay, or patch the user's existing overlay at the same url */
    async upsert(user: Requester, input: ProfileOverlayInput): Promise<{ overlay: ProfileOverlayRow; created: boolean }> {
        const username = user.email;
        const { token, mode, ...patch } = input;
        patch.url = ProfileOverlayControl.normalizeUrl(mode, patch.url);

        const existing = await this.byUrl(username, patch.url);

        if (existing && existing.mode !== mode) {
            throw new Err(400, null, `Overlay already exists with mode "${existing.mode}" - mode cannot be changed`);
        }

        await this.ensureSingleBasemap(username, mode, existing?.id);
        if (input.active) await this.activate(username, mode, existing?.id);
        if (typeof patch.parent === 'number') await this.ensureParent(username, mode, patch.parent, existing?.id);

        const basemap = await this.basemap(user, { mode, mode_id: patch.mode_id });
        patch.type = patch.type || basemap?.type;

        if (mode === 'basemap') patch.pos = -1;

        if (existing) {
            const overlay = await this.config.models.ProfileOverlay.commit(existing.id, {
                ...patch,
                styles: patch.styles ? ProfileOverlayControl.normalizeStyles(existing.id, patch.styles) : undefined,
                opacity: patch.opacity !== undefined ? String(patch.opacity) : undefined,
            });

            return { overlay, created: false };
        }

        if (patch.pos === undefined) patch.pos = await this.nextPos(username);

        let subscriptionToken: string | undefined = undefined;
        if (mode === 'mission') {
            if (!patch.mode_id) throw new Err(400, null, 'Mode: Mission must have mode_id set');

            const api = await new TAKServerControl(this.config).asUser(username);
            const sub = await api.Mission.subscribe(patch.mode_id, {
                uid: profileUid(username),
            }, { token });

            subscriptionToken = sub.data.token;
        }

        let overlay = await this.config.models.ProfileOverlay.generate({
            ...patch,
            mode,
            username,
            styles: [],
            opacity: String(patch.opacity || 1),
            token: subscriptionToken,
        });

        if (patch.styles && patch.styles.length) {
            overlay = await this.config.models.ProfileOverlay.commit(overlay.id, {
                styles: ProfileOverlayControl.normalizeStyles(overlay.id, patch.styles),
            });
        }

        return { overlay, created: true };
    }

    async patch(user: Requester, id: number, input: ProfileOverlayPatch): Promise<ProfileOverlayRow> {
        const username = user.email;
        const overlay = await this.from(username, id);

        if (input.url) input.url = ProfileOverlayControl.normalizeUrl(overlay.mode, input.url);
        if (input.active) await this.activate(username, overlay.mode, overlay.id);
        if (typeof input.parent === 'number') await this.ensureParent(username, overlay.mode, input.parent, overlay.id);
        if (overlay.mode === 'basemap') input.pos = -1;

        if (input.mode_id && input.mode_id !== overlay.mode_id) {
            const basemap = await this.basemap(user, { mode: overlay.mode, mode_id: input.mode_id });
            if (basemap && input.styles === undefined) input.styles = basemap.styles;
        }

        return await this.config.models.ProfileOverlay.commit(id, {
            ...input,
            styles: input.styles ? ProfileOverlayControl.normalizeStyles(id, input.styles) : undefined,
            opacity: input.opacity !== undefined ? String(input.opacity) : undefined,
        });
    }

    /**
     * Persist a bottom-first stack order for the user's ordinary overlays.
     * Basemaps keep their fixed position and are ignored if included.
     */
    async reorder(username: string, ids: Array<number>): Promise<Array<ProfileOverlayRow>> {
        if (new Set(ids).size !== ids.length) throw new Err(400, null, 'Duplicate overlay ids in order');

        const owned = ids.length
            ? await this.config.models.ProfileOverlay.list({
                    limit: ids.length,
                    where: sql`
                username = ${username}
                AND ${inArray(ProfileOverlay.id, ids)}
            `,
                })
            : { items: [] as Array<ProfileOverlayRow> };

        const byId = new Map(owned.items.map(overlay => [overlay.id, overlay]));
        for (const id of ids) {
            if (!byId.has(id)) throw new Err(404, null, `Overlay ${id} not found`);
        }

        const ordered = ids.map(id => byId.get(id)!).filter(overlay => overlay.mode !== 'basemap');

        return await this.config.pg.transaction(async (tx) => {
            const updated: Array<ProfileOverlayRow> = [];

            for (let pos = 0; pos < ordered.length; pos++) {
                const rows = await tx.update(ProfileOverlay)
                    .set({ pos, updated: sql`Now()` })
                    .where(eq(ProfileOverlay.id, ordered[pos].id))
                    .returning();

                updated.push(rows[0]);
            }

            return updated;
        });
    }

    /** Delete an overlay, tearing down its mission subscription if it has one */
    async delete(username: string, id: number): Promise<ProfileOverlayRow> {
        const overlay = await this.from(username, id);

        await this.config.models.ProfileOverlay.delete(overlay.id);

        if (overlay.mode === 'mission' && overlay.mode_id) {
            try {
                const api = await new TAKServerControl(this.config).asUser(username);
                await api.Mission.unsubscribe(overlay.mode_id, {
                    uid: profileUid(username),
                }, {
                    token: overlay.token || undefined,
                });
            } catch (err) {
                // Usually the Mission has already been deleted upstream
                console.error(err);
            }
        }

        return overlay;
    }

    /**
     * Check that each overlay's backing resource still exists, deleting those that don't.
     * Basemap rows are returned alongside their overlays so callers can serialize without re-fetching
     */
    async prune(user: Requester, overlays: Array<ProfileOverlayRow>): Promise<{
        kept: Array<ResolvedOverlay>;
        removed: Array<ProfileOverlayRow>;
    }> {
        const username = user.email;
        const api = overlays.some(o => o.mode === 'mission' && o.mode_id)
            ? await new TAKServerControl(this.config).asUser(username)
            : null;

        const results = await Promise.all(overlays.map(async (overlay): Promise<ResolvedOverlay | null> => {
            if (overlay.mode === 'profile' || overlay.mode === 'data') {
                const key = overlay.mode === 'profile'
                    ? `profile/${overlay.username}/${ProfileOverlayControl.assetName(overlay)}.pmtiles`
                    : `data/${overlay.mode_id}/${ProfileOverlayControl.assetName(overlay)}.pmtiles`;

                try {
                    return await S3.exists(key) ? { overlay } : null;
                } catch (err) {
                    // Only a confirmed missing asset removes an overlay
                    console.error(`Could not verify asset for overlay ${overlay.id} (${key})`, err);
                    return { overlay };
                }
            } else if (overlay.mode === 'basemap' || overlay.mode === 'overlay') {
                try {
                    if (!overlay.mode_id) throw new Error('mode_id is required');
                    return { overlay, basemap: await this.basemap(user, overlay) };
                } catch (err) {
                    console.error('Could not find basemap', err);
                    return null;
                }
            } else if (overlay.mode === 'mission' && overlay.mode_id && api) {
                const subscription = await this.subscription(username, overlay.mode_id);
                return (await api.Mission.access(overlay.mode_id, subscription)) ? { overlay } : null;
            }

            return { overlay };
        }));

        const kept: Array<ResolvedOverlay> = [];
        const removed: Array<ProfileOverlayRow> = [];

        const missing = new Set(overlays.filter((_, i) => !results[i]).map(overlay => overlay.id));

        results.forEach((result, i) => {
            if (result && !(result.overlay.parent !== null && missing.has(result.overlay.parent))) kept.push(result);
            else removed.push(overlays[i]);
        });

        await Promise.all(removed.map(overlay => this.config.models.ProfileOverlay.delete(overlay.id)));

        return { kept, removed };
    }

    /**
     * Ensure the given user has a Basemap overlay, creating one if necessary
     *
     * The admin configured default (`map::basemap`) is checked for existence and applied,
     * falling back to the first visible server raster Basemap. If no Basemap is
     * available this is a no-op.
     */
    async ensureDefaultBasemap(username: string): Promise<void> {
        const existing = await this.config.models.ProfileOverlay.count({
            where: sql`
                username = ${username}
                AND mode = 'basemap'
            `,
        });

        if (existing > 0) return;

        let basemap: (BasemapRow & { styles?: Array<unknown> }) | undefined = undefined;

        const configured = await this.config.models.Setting.typed('map::basemap', null);

        if (configured.value !== null) {
            try {
                const candidate = await this.config.models.Basemap.from(Number(configured.value));

                if (candidate.username || candidate.overlay || candidate.hidden) {
                    console.error(`Configured Default Basemap (map::basemap: ${configured.value}) is not a visible, non-overlay Server Basemap - falling back`);
                } else {
                    basemap = candidate;
                }
            } catch (err) {
                console.error(`Configured Default Basemap (map::basemap: ${configured.value}) could not be found - falling back`, err);
            }
        }

        if (!basemap) {
            const fallback = await this.config.models.Basemap.list({
                limit: 1,
                order: GenericListOrder.ASC,
                sort: 'name',
                where: sql`
                    username IS NULL
                    AND overlay = False
                    AND hidden = False
                    AND type = 'raster'
                `,
            });

            if (fallback.items.length) basemap = fallback.items[0];
        }

        if (!basemap) return;

        try {
            const overlay = await this.config.models.ProfileOverlay.generate({
                name: basemap.name,
                username,
                pos: -1,
                type: basemap.type,
                mode: 'basemap',
                mode_id: String(basemap.id),
                url: `/api/basemap/${basemap.id}/tiles`,
                frequency: basemap.frequency,
            });

            // Vector basemaps are unrenderable without their style layers - the
            // frontend fallback generates CoT styles bound to a source-layer that
            // won't exist in an arbitrary tileset. Persisted ProfileOverlay styles
            // are namespaced to the overlay (see Overlay.create in the frontend):
            // layer ids are prefixed with the overlay id and the source is the
            // overlay id, which is why this can't be set in the generate() above.
            const styles = (basemap.styles ?? []) as Array<Record<string, unknown>>;

            if (styles.length) {
                await this.config.models.ProfileOverlay.commit(overlay.id, {
                    styles: styles.map(layer => ({
                        ...layer,
                        id: `${overlay.id}-${String(layer.id)}`,
                        source: String(overlay.id),
                    })),
                });
            }
        } catch (err) {
            // A concurrent login may have already provisioned the overlay - (username, url) is unique
            if (!String(err).includes(DUPLICATE_CONSTRAINT)) throw err;
        }
    }

    /** Provision the admin default terrain (`map::terrain`) as a hidden raster-dem overlay */
    async ensureDefaultTerrain(username: string): Promise<void> {
        const configured = await this.config.models.Setting.typed('map::terrain', null);
        if (configured.value === null) return;

        const existing = await this.config.models.ProfileOverlay.count({
            where: sql`
                username = ${username}
                AND type = 'raster-dem'
            `,
        });

        if (existing > 0) return;

        let terrain: BasemapRow;
        try {
            terrain = await this.config.models.Basemap.from(Number(configured.value));
        } catch (err) {
            console.error(`Configured Default Terrain (map::terrain: ${configured.value}) could not be found`, err);
            return;
        }

        if (terrain.type !== 'raster-dem' || terrain.username) {
            console.error(`Configured Default Terrain (map::terrain: ${configured.value}) is not a raster-dem Server Basemap`);
            return;
        }

        try {
            await this.config.models.ProfileOverlay.generate({
                name: terrain.name,
                username,
                pos: await this.nextPos(username),
                type: terrain.type,
                visible: false,
                mode: 'overlay',
                mode_id: String(terrain.id),
                url: `/api/basemap/${terrain.id}/tiles`,
                frequency: terrain.frequency,
            });
        } catch (err) {
            if (!String(err).includes(DUPLICATE_CONSTRAINT)) throw err;
        }
    }

    /** Remove every overlay owned by a user - part of the user erase cascade */
    async eraseUser(username: string, db: Db = this.config.pg): Promise<void> {
        await db.delete(ProfileOverlay).where(eq(ProfileOverlay.username, username));
    }

    /** Clear iconset references ahead of iconset deletion - applies across all users */
    async detachIconsets(iconsets: Array<string>, db: Db = this.config.pg): Promise<void> {
        if (!iconsets.length) return;
        await db.update(ProfileOverlay).set({ iconset: null }).where(inArray(ProfileOverlay.iconset, iconsets));
    }
}
