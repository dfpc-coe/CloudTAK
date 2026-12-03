import type { Static } from '@sinclair/typebox';
import { sql } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import type { GenericListInput } from '@openaddresses/batch-generic';
import Auth, { AuthUser, AuthResource, AuthResourceAccess } from '../../../common/auth.js';
import type { CoreEntityTimeline } from '../../../common/schema.js';
import { CoreEntityTimeline_Type, LayerMapping_Destination } from '../../../common/enums.js';
import type { CoreEntityTimelineResponse, CoreEntityTimelineCounts, CoreEntityTimelineInput, CoreEntityTimelinePatch } from '../../../common/types.js';
import type ConfigStateless from '../../config.js';
import EntityControl from './entity.js';
import { uniqueViolation } from '../pg-error.js';

type Row = InferSelectModel<typeof CoreEntityTimeline>;
type Entry = Static<typeof CoreEntityTimelineResponse>;

const EXTERNAL_ID_CONFLICT = 'external_id is already used by another entry of this Entity';

export default class TimelineControl {
    config: ConfigStateless;
    eventControl: EntityControl;
    deviceControl: EntityControl;

    constructor(config: ConfigStateless) {
        this.config = config;
        this.eventControl = new EntityControl(config, 'Event');
        this.deviceControl = new EntityControl(config, 'Device');
    }

    /**
     * Load the Entity's sharing columns and the access rules of its kind - a
     * token must also hold read access to that kind (`event:read` or `device:read`)
     */
    async #entity(auth: AuthUser | AuthResource, id: string) {
        const entity = await this.config.models.CoreEntity.shared_from(id);
        const device = entity.kind === LayerMapping_Destination.COREDEVICE;

        await Auth.ensure_scope(this.config, auth, device ? 'device:read' : 'event:read');

        const control = device ? this.deviceControl : this.eventControl;
        const connection = auth instanceof AuthResource ? await control.resourceConnection(auth) : null;

        return { entity, control, connection };
    }

    /** The requester must be able to see the Entity the Timeline belongs to */
    async ensureAccess(auth: AuthUser | AuthResource, id: string): Promise<void> {
        const { entity, control, connection } = await this.#entity(auth, id);
        await control.ensureAccess(auth, entity, connection);
    }

    /** The requester must be able to edit the Entity the Timeline belongs to */
    async ensureEditable(auth: AuthUser | AuthResource, id: string): Promise<void> {
        const { entity, control, connection } = await this.#entity(auth, id);
        await control.ensureEditable(auth, entity, connection);
    }

    /** Load an entry, ensuring it belongs to the Entity in the URL */
    async #entry(entity: string, entry: string): Promise<Row> {
        const loaded = await this.config.models.CoreEntityTimeline.from(entry);
        if (loaded.entity !== entity) throw new Err(404, null, 'Entry does not belong to this Entity');
        return loaded;
    }

    /** Users may only change their own entries unless they are an admin */
    async ensureAuthor(auth: AuthUser | AuthResource, entity: string, entry: string): Promise<void> {
        const loaded = await this.#entry(entity, entry);

        if (auth instanceof AuthUser && !auth.is_admin() && loaded.username !== auth.email) {
            throw new Err(403, null, 'Only the author of a Timeline entry may change it');
        }
    }

    /** Users are recorded by username, Layer tokens by their Layer, Connection tokens only by the display name they supply */
    #attribution(auth: AuthUser | AuthResource, author: string) {
        if (auth instanceof AuthUser) {
            return { username: auth.email, layer: null, author: author || auth.email };
        } else {
            const layer = auth.access === AuthResourceAccess.LAYER && typeof auth.id === 'number' ? auth.id : null;
            return { username: null, layer, author };
        }
    }

    /** Replace the layer id with the Layer's id & name */
    async #hydrate(rows: Array<Row>): Promise<Array<Entry>> {
        const ids = [...new Set(rows.map(r => r.layer).filter((id): id is number => id !== null))];

        const names = await this.config.models.Layer.names(ids);

        return rows.map(row => ({
            ...row,
            layer: row.layer !== null && names.has(row.layer) ? { id: row.layer, name: names.get(row.layer)! } : null,
        }));
    }

    async #hydrateOne(row: Row): Promise<Entry> {
        return (await this.#hydrate([row]))[0];
    }

    /** Entries of each type on the Entity matching the text filter */
    async #counts(entity: string, filter: string): Promise<Static<typeof CoreEntityTimelineCounts>> {
        const rows = await this.config.models.CoreEntityTimeline.counts(entity, filter);

        const result = Object.fromEntries(Object.values(CoreEntityTimeline_Type).map(type => [type, 0]));
        for (const row of rows) result[row.type] = row.count;

        return result;
    }

    async list(entity: string, query: Omit<GenericListInput, 'where'> & {
        filter: string;
        type?: CoreEntityTimeline_Type;
    }): Promise<{
        total: number;
        counts: Static<typeof CoreEntityTimelineCounts>;
        items: Array<Entry>;
    }> {
        const list = await this.config.models.CoreEntityTimeline.filtered(entity, query);

        return {
            total: list.total,
            counts: await this.#counts(entity, query.filter),
            items: await this.#hydrate(list.items),
        };
    }

    async from(entity: string, entry: string): Promise<Entry> {
        return await this.#hydrateOne(await this.#entry(entity, entry));
    }

    async create(auth: AuthUser | AuthResource, entity: string, input: Static<typeof CoreEntityTimelineInput>): Promise<Entry> {
        const entry = await this.config.models.CoreEntityTimeline.generate({
            ...input,
            ...this.#attribution(auth, input.author),
            entity,
        }).catch(uniqueViolation(EXTERNAL_ID_CONFLICT));

        return await this.#hydrateOne(entry);
    }

    /** Entries with an external_id already present on the Entity are updated in place */
    async upsert(auth: AuthUser | AuthResource, entity: string, entries: Array<Static<typeof CoreEntityTimelineInput>>): Promise<Array<Entry>> {
        const items = await this.config.models.CoreEntityTimeline.upsertMany(entries.map(entry => ({
            ...entry,
            ...this.#attribution(auth, entry.author),
            entity,
        })));

        return await this.#hydrate(items);
    }

    async update(entry: string, patch: Static<typeof CoreEntityTimelinePatch>): Promise<Entry> {
        const updated = await this.config.models.CoreEntityTimeline.commit(entry, {
            ...patch,
            updated: sql`Now()`,
        }).catch(uniqueViolation(EXTERNAL_ID_CONFLICT));

        return await this.#hydrateOne(updated);
    }

    async delete(entry: string): Promise<void> {
        await this.config.models.CoreEntityTimeline.delete(entry);
    }
}
