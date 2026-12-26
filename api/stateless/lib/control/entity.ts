import Err from '@openaddresses/batch-error';
import type { SQL } from 'drizzle-orm';
import { AuthUser, AuthResourceAccess } from '../../../common/auth.js';
import type { AuthResource } from '../../../common/auth.js';
import type ConfigStateless from '../../config.js';
import { scopedWhere, END_NOW } from '../../../common/models/CoreEntity.js';
import { userChannels, userChannelList, connectionChannelList, userWriteChannels, connectionWriteChannels, ensureWriteChannels, readable, writable } from '../../../common/control/tak-channels.js';
import type { Channel } from '../../../common/control/tak-channels.js';
import { isOwnerOrAdmin } from '../../../common/access.js';
import type { Static } from '@sinclair/typebox';
import type { CoreDeviceResponse, CoreEventResponse } from '../../../common/types.js';

export type EntityKind = 'Event' | 'Device';

/** The columns of a Core Event or Device response that access control and sharing depend on */
export type EntityRow<K extends EntityKind> = K extends 'Device'
    ? Static<typeof CoreDeviceResponse>
    : Static<typeof CoreEventResponse>;

export type SharedEntity = {
    username: string | null;
    connection: number | null;
    channels: Array<number>;
    editable: boolean;
};

/**
 * Access control and Channel sharing rules shared by the Core Event & Core
 * Device endpoints and the Assignment & Effect endpoints nested beneath Events
 */
export default class EntityControl<K extends EntityKind = EntityKind> {
    config: ConfigStateless;
    kind: K;

    constructor(config: ConfigStateless, kind: K) {
        this.config = config;
        this.kind = kind;
    }

    /** An Entity the requester can see */
    async from(auth: AuthUser | AuthResource, id: string, connection: number | null): Promise<EntityRow<K>> {
        const entity = await this.fromUnchecked(id);

        await this.ensureAccess(auth, entity, connection);

        return entity;
    }

    /** An Entity the requester can edit */
    async fromEditable(auth: AuthUser | AuthResource, id: string, connection: number | null): Promise<EntityRow<K>> {
        const entity = await this.fromUnchecked(id);

        await this.ensureEditable(auth, entity, connection);

        return entity;
    }

    /** An Entity for its creator alone - `action` names what only they may do */
    async fromCreator(auth: AuthUser | AuthResource, id: string, connection: number | null, action: string): Promise<EntityRow<K>> {
        const entity = await this.fromUnchecked(id);

        if (!this.isCreator(auth, entity, connection)) {
            throw new Err(403, null, `Only the ${this.kind} creator can ${action} this ${this.kind}`);
        }

        return entity;
    }

    async fromUnchecked(id: string): Promise<EntityRow<K>> {
        const entity = this.kind === 'Device'
            ? await this.config.models.CoreDevice.augmented_from(id)
            : await this.config.models.CoreEntity.augmented_from(id);

        return entity as EntityRow<K>;
    }

    /**
     * Resolve the Connection a Connection or Layer resource token belongs to
     */
    async resourceConnection(auth: AuthResource): Promise<number> {
        if (auth.access === AuthResourceAccess.LAYER) {
            if (auth.id === undefined) throw new Err(401, null, 'Layer Resource Token must contain a Layer ID');
            const layer = await this.config.models.Layer.from(auth.id);
            if (layer.connection === null) throw new Err(401, null, 'Layer is not associated with a Connection');
            return layer.connection;
        } else {
            if (auth.id === undefined) throw new Err(401, null, 'Connection Resource Token must contain a Connection ID');
            const connection = await this.config.models.Connection.from(auth.id);
            return connection.id;
        }
    }

    /**
     * Is the requester the creator of the Entity - the user that created it,
     * a System Admin, or a Connection/Layer token belonging to the Connection
     * that created it
     */
    isCreator(auth: AuthUser | AuthResource, entity: SharedEntity, connection: number | null): boolean {
        if (auth instanceof AuthUser) {
            return isOwnerOrAdmin(auth, entity);
        } else {
            return connection !== null && entity.connection === connection;
        }
    }

    /**
     * WHERE of a list of the Entities visible to the requester - those of the
     * Connection of a Connection/Layer token, every Entity for System Admins,
     * and for any other user the ones they created or that are shared with one
     * of their active channels
     */
    async listWhere(auth: AuthUser | AuthResource, query: { filter: string; channel?: number | number[] }): Promise<SQL> {
        const channel = query.channel === undefined
            ? []
            : Array.isArray(query.channel) ? query.channel : [query.channel];

        if (!(auth instanceof AuthUser)) {
            return scopedWhere(query.filter, { connection: await this.resourceConnection(auth) }, channel);
        } else if (auth.is_admin()) {
            return scopedWhere(query.filter, null, channel);
        } else {
            return scopedWhere(query.filter, { username: auth.email, channels: [...await userChannels(this.config, auth.email)] }, channel);
        }
    }

    /**
     * The ended time an update sets on an Event - active is a convenience over
     * ended where false ends the Event now and true clears ended, an explicit
     * ended always wins. Undefined leaves ended as it is
     */
    ended(active: boolean | undefined, ended: string | null | undefined): string | null | SQL | undefined {
        if (ended !== undefined) return ended;
        if (active === false) return END_NOW;
        if (active === true) return null;
        return undefined;
    }

    /**
     * An Entity is visible to its creator, System Admins, any user with an
     * active channel the Entity has been shared with, and Connection/Layer
     * tokens belonging to the Connection that created it or whose Connection
     * has an active channel the Entity has been shared with - the same rule
     * under which Outgoing Layers are delivered the Entity
     */
    async ensureAccess(auth: AuthUser | AuthResource, entity: SharedEntity, connection: number | null): Promise<void> {
        if (this.isCreator(auth, entity, connection)) return;

        await this.sharedChannels(auth, entity, connection);
    }

    /**
     * The requester's channels once one of the active channels they receive
     * from is found to be shared with the Entity
     */
    async sharedChannels(auth: AuthUser | AuthResource, entity: SharedEntity, connection: number | null): Promise<{ shared: number[]; channels: Channel[] }> {
        const shared = (entity.channels || []).map(c => Number(c));
        if (shared.length) {
            let channels: Channel[] | null = null;

            if (auth instanceof AuthUser) {
                channels = await userChannelList(this.config, auth.email);
            } else if (connection !== null) {
                channels = await connectionChannelList(this.config, await this.config.models.Connection.from(connection));
            }

            if (channels) {
                const active = readable(channels);
                if (shared.some(c => active.has(c))) return { shared, channels };
            }
        }

        throw new Err(403, null, `You do not have permission to access this ${this.kind}`);
    }

    /**
     * An Entity can be edited by its creator and by anyone that can access it
     * through an active channel they can also send to - unless its creator
     * has disabled editing, in which case only the creator can edit it
     */
    async ensureEditable(auth: AuthUser | AuthResource, entity: SharedEntity, connection: number | null): Promise<void> {
        if (this.isCreator(auth, entity, connection)) return;

        const { shared, channels } = await this.sharedChannels(auth, entity, connection);

        if (!entity.editable) {
            throw new Err(403, null, `The ${this.kind} creator has disabled editing of this ${this.kind}`);
        }

        const send = writable(channels, { active: true });
        if (!shared.some(c => send.has(c))) {
            throw new Err(403, null, `You have read-only access to the Channels this ${this.kind} is shared with`);
        }
    }

    /**
     * The active Channels a Connection can send to - what an Entity of the
     * Connection is shared with when no Channels are chosen for it
     */
    async inheritedChannels(connection: number): Promise<number[]> {
        return Array.from(await connectionWriteChannels(this.config, await this.config.models.Connection.from(connection), { active: true }));
    }

    /**
     * Reject Channels the requester cannot send to on the TAK Server - a
     * Channel that does not exist is one nobody can send to
     */
    async ensureWrite(auth: AuthUser | AuthResource, connection: number | null, channels: number[]): Promise<void> {
        if (!channels.length) return;

        if (auth instanceof AuthUser) {
            ensureWriteChannels(await userWriteChannels(this.config, auth.email), channels, 'you are');
        } else {
            if (connection === null) throw new Err(400, null, 'channels cannot be validated without a Connection');
            const allowed = await connectionWriteChannels(this.config, await this.config.models.Connection.from(connection));
            ensureWriteChannels(allowed, channels, 'the Connection is');
        }
    }

    /**
     * Channels a new Entity is shared with - a user must choose them, a
     * Connection or Layer token that omits them shares the Entity with the
     * Channels of its Connection. Chosen Channels must be ones the requester
     * can send to
     */
    async createChannels(auth: AuthUser | AuthResource, connection: number | null, requested: number[] | undefined): Promise<number[]> {
        if (requested) {
            await this.ensureWrite(auth, connection, requested);
            return requested;
        }

        if (connection === null) throw new Err(400, null, `channels is required - at least one Channel to share the ${this.kind} with`);

        const channels = await this.inheritedChannels(connection);
        if (!channels.length) throw new Err(400, null, `The Connection has no active Channels to share the ${this.kind} with - provide channels`);

        return channels;
    }

    /**
     * Channels to set on an updated Entity - the requested Channels replace
     * the current ones, and an Entity of a Connection that has none is filled
     * in with the Channels of its Connection so it is never left unshared.
     * Channels added to the Entity must be ones the requester can send to.
     * Undefined leaves the Entity's Channels as they are
     */
    async fillChannels(auth: AuthUser | AuthResource, connection: number | null, entity: SharedEntity, requested: number[] | undefined): Promise<number[] | undefined> {
        if (requested) {
            const current = new Set((entity.channels || []).map(c => Number(c)));
            await this.ensureWrite(auth, connection, requested.filter(channel => !current.has(channel)));
            return requested;
        }

        if (entity.channels.length || entity.connection === null) return undefined;

        const channels = await this.inheritedChannels(entity.connection);
        return channels.length ? channels : undefined;
    }
}
