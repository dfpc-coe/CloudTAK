import type { Static } from '@sinclair/typebox';
import type { TAKAPI } from '@tak-ps/node-tak';
import type { Mission, MissionChange, MissionOptions } from '@tak-ps/node-tak/lib/api/mission';
import Err from '@openaddresses/batch-error';
import { sql } from 'drizzle-orm';
import Auth, { AuthUser, hasScope, type AnyRequest } from '../../../common/auth.js';
import TAKServerControl, { profileUid } from '../../../common/control/takserver.js';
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

/**
 * Request scoped helpers shared by the Marti Mission endpoints
 */
export default class MissionControl {
    config: ConfigStateless;
    takserver: TAKServerControl;
    overlays: ProfileOverlayControl;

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

    /**
     * Refuse a role change or removal that would leave a Mission without an owner
     *
     * Mirrors how TAK Server matches subscriptions - a change with a username applies
     * to every subscription of that username, otherwise only to the given clientUid.
     * A change without a role is a removal.
     */
    async assertOwnerRemains(
        api: TAKAPI,
        guid: string,
        changes: Array<{ clientUid: string; username?: string; role?: string }>,
        opts: Static<typeof MissionOptions>,
    ): Promise<void> {
        const leaving = changes.filter((change) => change.role !== 'MISSION_OWNER');
        if (!leaving.length) return;

        const subscribers = await api.Mission.subscriptionRoles(guid, opts);
        const owners = subscribers.data.filter((sub) => sub.role.type === 'MISSION_OWNER');
        if (!owners.length) return;

        const remaining = owners.filter((owner) => {
            return !leaving.some((change) => {
                return change.username
                    ? owner.username === change.username
                    : owner.clientUid === change.clientUid;
            });
        });

        if (!remaining.length) {
            throw new Err(409, null, 'A Data Sync must keep at least one owner');
        }
    }
}
