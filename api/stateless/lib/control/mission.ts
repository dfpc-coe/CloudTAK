import type { Static } from '@sinclair/typebox';
import type { TAKAPI } from '@tak-ps/node-tak';
import type { Mission, MissionChange, MissionOptions } from '@tak-ps/node-tak/lib/api/mission';
import Err from '@openaddresses/batch-error';
import { sql } from 'drizzle-orm';
import Auth, { AuthUser, hasScope, type AuthResource, type AnyRequest } from '../../../common/auth.js';
import TAKServerControl, { profileUid } from '../../../common/control/takserver.js';
import ConnectionControl from '../../../common/control/connection.js';
import ProfileOverlayControl from '../../../common/control/profile-overlay.js';
import type ConfigStateless from '../../config.js';

export type MissionContext = {
    user: AuthUser;
    api: TAKAPI;
    opts: Static<typeof MissionOptions>;
};

export type MissionScopedContext = {
    api: TAKAPI;
    opts: Static<typeof MissionOptions>;
    creatorUid: string;
    username: string;
    /** Permissions of the Layer token making the request - null for a user, who is not scoped */
    permissions: Array<string> | null;
};

export type SharedMission = {
    name: string;
    guid: string;
    token?: string;
    data?: number;
};

/**
 * Request scoped helpers shared by the Marti Mission endpoints
 */
export default class MissionControl {
    config: ConfigStateless;
    takserver: TAKServerControl;
    overlays: ProfileOverlayControl;

    static NAME_ATTEMPTS = 25;

    constructor(config: ConfigStateless) {
        this.config = config;
        this.takserver = new TAKServerControl(config);
        this.overlays = new ProfileOverlayControl(config);
    }

    /**
     * Mission auth options for a request - an explicit MissionAuthorization
     * header takes precedence over the token stored on the user's subscription
     */
    async options(req: AnyRequest, username: string, guid: string): Promise<Static<typeof MissionOptions>> {
        if (req.headers['missionauthorization']) {
            return { token: String(req.headers['missionauthorization']) };
        }

        return await this.overlays.subscription(username, guid);
    }

    /**
     * Build a TAK API client with the requesting user's certificate and
     * resolve the Mission auth options for the given Mission
     */
    async context(req: AnyRequest, guid: string): Promise<MissionContext> {
        const user = await Auth.as_user(this.config, req);
        const api = await this.takserver.asUser(user.email);
        const opts = await this.options(req, user.email, guid);

        return { user, api, opts };
    }

    /**
     * Build a TAK API client for the user or Layer token the route authorized -
     * a Layer token acts as its Connection, using the token of a Data Sync of
     * that Connection when the Mission is one
     */
    async scoped(req: AnyRequest, guid?: string): Promise<MissionScopedContext> {
        const authed = await Auth.is_auth(this.config, req);

        if (authed instanceof AuthUser) {
            return {
                api: await this.takserver.asUser(authed.email),
                opts: guid ? await this.options(req, authed.email, guid) : {},
                creatorUid: profileUid(authed.email),
                username: authed.email,
                permissions: null,
            };
        }

        const layer = await Auth.layer(this.config, authed);
        if (!layer.connection) throw new Err(400, null, 'Layer is not attached to a Connection');

        const connection = await this.config.models.Connection.from(layer.connection);

        return {
            api: await this.takserver.asConnection(connection),
            opts: guid ? await this.connectionOptions(req, connection.id, guid) : {},
            creatorUid: `connection-${connection.id}-layer-${layer.id}`,
            username: `connection-${connection.id}-layer-${layer.id}`,
            permissions: layer.permissions,
        };
    }

    /**
     * Remove the parts of a Mission that a Layer token does not hold the read
     * permission for - features, files, layers, logs & changes
     */
    static redact<M extends Partial<Static<typeof Mission>>>(mission: M, permissions: Array<string> | null): M {
        if (!permissions) return mission;

        const redacted = { ...mission };

        if (redacted.uids && !hasScope(permissions, 'mission-feature:read')) redacted.uids = [];
        if (redacted.contents && !hasScope(permissions, 'mission-file:read')) redacted.contents = [];
        if (redacted.mapLayers && !hasScope(permissions, 'mission-layer:read')) redacted.mapLayers = [];
        if (redacted.logs && !hasScope(permissions, 'mission-log:read')) delete redacted.logs;

        if (redacted.missionChanges) {
            redacted.missionChanges = MissionControl.changes(redacted.missionChanges, permissions);
        }

        return redacted;
    }

    /**
     * Remove the Mission Changes that describe a feature, file, layer or log a
     * Layer token does not hold the read permission for
     */
    static changes<C extends Static<typeof MissionChange>>(changes: Array<C>, permissions: Array<string> | null): Array<C> {
        if (!permissions) return changes;

        const feature = hasScope(permissions, 'mission-feature:read');
        const file = hasScope(permissions, 'mission-file:read');
        const layer = hasScope(permissions, 'mission-layer:read');
        const log = hasScope(permissions, 'mission-log:read');

        return changes.filter((change) => {
            const entry = change as C & { mapLayer?: unknown; logEntry?: unknown };

            if (!feature && (entry.contentUid != null || entry.details != null)) return false;
            if (!file && entry.contentResource != null) return false;
            if (!layer && entry.mapLayer != null) return false;
            if (!log && entry.logEntry != null) return false;

            return true;
        });
    }

    /**
     * Create a Mission shared with the given Channels - as the user, or for a
     * Connection or Layer token as a Data Sync of its Connection so that the
     * Mission token is retained for its Layers. The Mission is named
     * <year>-<month>-<day>-<name>, with a counter appended while that is taken
     */
    async createShared(auth: AuthUser | AuthResource, connection: number | null, input: {
        name: string;
        date: Date;
        description: string;
        channels: number[];
    }): Promise<SharedMission> {
        const { api, creatorUid } = await this.owner(auth, connection);

        const group = Array.from(new Set(
            (await api.Group.list({ useCache: true })).data
                .filter(group => input.channels.includes(group.bitpos))
                .map(group => group.name),
        ));

        if (!group.length) throw new Err(400, null, 'None of the channels could be resolved to a TAK Server Channel to share the Mission with');

        const base = `${input.date.toISOString().slice(0, 10)}-${input.name.trim()}`;

        // TAK Server answers a create for an existing name by updating that Mission
        let name = base;
        for (let i = 2; await api.Mission.get(name, {}).then(() => true, () => false); i++) {
            if (i > MissionControl.NAME_ATTEMPTS) throw new Err(409, null, `A Mission named "${base}" already exists`);
            name = `${base}-${i}`;
        }

        const mission = await api.Mission.create({
            name,
            description: input.description,
            creatorUid,
            group,
        });

        const shared: SharedMission = { name: mission.name, guid: mission.guid, token: mission.token };

        if (connection !== null) {
            try {
                const data = await this.config.models.Data.generate({
                    name: mission.name,
                    description: input.description,
                    connection,
                    mission_sync: true,
                    mission_guid: mission.guid,
                    mission_token: mission.token,
                    mission_groups: group,
                });

                shared.data = data.id;
            } catch (err) {
                await this.removeShared(auth, connection, shared);
                throw err;
            }
        }

        return shared;
    }

    /**
     * Remove a Mission made by createShared, along with its Data Sync - used
     * to roll the Mission back, so a failure is logged and not thrown
     */
    async removeShared(auth: AuthUser | AuthResource, connection: number | null, shared: SharedMission): Promise<void> {
        try {
            const { api, creatorUid } = await this.owner(auth, connection);

            await api.Mission.delete(shared.guid, { creatorUid, deepDelete: true }, { token: shared.token });

            if (shared.data !== undefined) await this.config.models.Data.delete(shared.data);
        } catch (err) {
            console.error(`not ok - failed to remove Mission ${shared.guid}:`, err);
        }
    }

    private async owner(auth: AuthUser | AuthResource, connection: number | null): Promise<{ api: TAKAPI; creatorUid: string }> {
        if (auth instanceof AuthUser) {
            return { api: await this.takserver.asUser(auth.email), creatorUid: profileUid(auth.email) };
        }

        if (connection === null) throw new Err(400, null, 'A Mission cannot be created without a Connection');

        const owner = await this.config.models.Connection.from(connection);
        ConnectionControl.assertWritable(owner);

        return { api: await this.takserver.asConnection(owner), creatorUid: `connection-${owner.id}` };
    }

    private async connectionOptions(req: AnyRequest, connection: number, guid: string): Promise<Static<typeof MissionOptions>> {
        if (req.headers['missionauthorization']) {
            return { token: String(req.headers['missionauthorization']) };
        }

        const data = await this.config.models.Data.list({
            limit: 1,
            where: sql`connection = ${connection} AND (mission_guid = ${guid} OR name = ${guid})`,
        });

        return { token: data.items[0]?.mission_token || undefined };
    }
}
