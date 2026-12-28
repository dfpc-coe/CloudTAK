import Err from '@openaddresses/batch-error';
import WebSocket from 'ws';
import { MachineConnConfig, ProfileConnConfig, AdminConnConfig, isCoreEntitySubmitter } from '../../../common/connection-config.js';
import { WebSocket_Event } from '../../../common/enums.js';
import type { Connection } from '../../../common/schema.js';
import type { InferSelectModel } from 'drizzle-orm';
import type { GeofenceStatus } from '../connection-geofence.js';
import type { HubClient, ConnStatus, PoolSummary, PresenceMap, SubmitCotsRequest, WebSocketRevoke } from '../../../common/hub/index.js';
import type { Channel } from '../../../common/control/tak-channels.js';
import type ConfigStateful from '../../config.js';
import { toSecondary } from '../location-arbiter.js';
import ConnectionControl from '../../../common/control/connection.js';
import ProfileControl from '../../../common/control/profile.js';

export default class LocalHub implements HubClient {
    config: ConfigStateful;

    constructor(config: ConfigStateful) {
        this.config = config;
    }

    async connectionSync(id: number, opts: { force?: boolean; deleted?: boolean } = {}): Promise<ConnStatus> {
        if (opts.deleted) {
            this.config.conns.delete(id);
            return this.config.conns.status(id);
        }

        let connection: InferSelectModel<typeof Connection> | undefined;
        try {
            connection = await ConnectionControl.fromUnchecked(this.config, id);
        } catch (err) {
            if (err instanceof Error && 'status' in err && err.status === 404) {
                connection = undefined;
            } else {
                throw err;
            }
        }

        if (!connection || !connection.enabled) {
            this.config.conns.delete(id);
        } else {
            if (opts.force && this.config.conns.has(id)) {
                this.config.conns.delete(id);
            }

            if (!this.config.conns.has(id)) {
                await this.config.conns.add(new MachineConnConfig(this.config, connection));
            }
        }

        return this.config.conns.status(id);
    }

    async profileSync(username: string): Promise<void> {
        this.config.conns.delete(username);

        // Open sockets are bound to the dropped connection - clients reconnect to the new one
        for (const client of [...(this.config.wsClients.get(username) || [])]) {
            client.ws.close(1000, 'Certificate Changed');
        }
    }

    async connectionStatus(ids: Array<number | string>): Promise<Record<string, ConnStatus>> {
        const statuses: Record<string, ConnStatus> = {};

        for (const id of ids) {
            statuses[String(id)] = this.config.conns.status(id);
        }

        return statuses;
    }

    async connectionChannels(id: number | string): Promise<Channel[] | null> {
        const client = this.config.conns.get(id);
        if (!client || !client.ready || !client.channelsLoaded) return null;

        return [...client.channels.values()];
    }

    async connectionSummary(): Promise<PoolSummary> {
        const summary: PoolSummary = { dead: 0, live: 0, unknown: 0 };

        for (const conn of this.config.conns.values()) {
            summary[this.config.conns.status(conn.config.id)]++;
        }

        return summary;
    }

    async serverRefresh(opts: { refreshAll?: boolean } = {}): Promise<ConnStatus> {
        await this.config.serverReload();

        if (opts.refreshAll) {
            await this.config.conns.refresh();

            for (const [key, clients] of [...this.config.wsClients.entries()]) {
                if (/^\d+$/.test(key)) continue;

                for (const client of [...clients]) {
                    client.ws.close(1000, 'Server Configuration Changed');
                }
            }

            return this.config.conns.status(0);
        }

        this.config.conns.delete(0);

        if (this.config.server.connection && this.config.server.auth.cert && this.config.server.auth.key) {
            await this.config.conns.add(new AdminConnConfig(this.config));
        }

        return this.config.conns.status(0);
    }

    async submitCots(req: SubmitCotsRequest): Promise<void> {
        let relay = false;
        if (req.selfLocation && typeof req.connection === 'string') {
            const decision = this.config.locationArbiter.decide(req.connection, { ...req.selfLocation, channel: 'post' });
            if (decision.changed) this.config.conns.sendStatus(req.connection);
            if (decision.secondary) {
                for (const cot of req.cots) toSecondary(cot, decision.secondary);
            } else if (!decision.accept) {
                // Not an error, the native layer must not retry
                return;
            }
            relay = req.selfLocation.source !== 'none';
        }

        let client = this.config.conns.get(req.connection);

        if (req.ensureProfile && typeof req.connection === 'string') {
            const profile = await new ProfileControl(this.config).fromUnchecked(req.connection);

            if (!profile.auth || !profile.auth.cert || !profile.auth.key) {
                throw new Err(400, null, 'Profile auth certificate not configured');
            }

            const ensured = await this.config.conns.add(new ProfileConnConfig(this.config, req.connection, profile.auth));

            if (ensured !== client) {
                client = ensured;
                await client.awaitSecure();
            }
        }

        if (req.confirm) {
            if (!client?.ready) throw new Err(503, null, 'TAK Connection is not ready');
            await client.tak.write(req.cots, { stripFlow: true });
            return;
        }

        if (!client) {
            if (req.ifPooled) return;
            throw new Err(200, null, 'Received but Connection Paused');
        }

        if (req.write !== false) {
            void client.tak.write(req.cots, { stripFlow: true });
        }

        if (req.broadcast) {
            this.config.conns.cots(client.config, req.cots).catch((err) => {
                console.error(`Error: Failed to broadcast CoTs for ${req.connection}:`, err);
            });
        } else if (relay) {
            // TAK Server does not echo a CoT to the connection that sent it
            this.config.conns.cots(client.config, req.cots, { excludeSession: req.selfLocation?.session }).catch((err) => {
                console.error(`Error: Failed to relay self location for ${req.connection}:`, err);
            });
        }
    }

    async wsNotify(key: string, payload: unknown, excludeSession?: string, event: WebSocket_Event = WebSocket_Event.MAP): Promise<void> {
        const clients = this.config.wsClients.get(key) || [];
        if (!clients.length) return;

        const raw = JSON.stringify(payload);

        for (const client of clients) {
            if (!client.events.includes(event)) continue;
            if (excludeSession && client.session && client.session === excludeSession) continue;
            if (client.ws.readyState !== WebSocket.OPEN) continue;

            try {
                client.ws.send(raw);
            } catch (err) {
                console.error(`Error: Failed to send event to client of ${key}:`, err);
            }
        }
    }

    async wsPresence(keys: string[]): Promise<PresenceMap> {
        const presence: PresenceMap = {};

        for (const key of keys) {
            const clients = this.config.wsClients.get(key) || [];

            presence[key] = {
                active: clients.length > 0,
                sessions: clients
                    .map(client => client.session)
                    .filter((session): session is string => session !== undefined),
            };
        }

        return presence;
    }

    async wsRevoke(revoke: WebSocketRevoke): Promise<void> {
        const sessions = new Set(revoke.sessions);
        const tokens = new Set(revoke.tokens);
        const usernames = new Set(revoke.usernames);
        const elevated = new Set(revoke.elevated);

        for (const [key, clients] of this.config.wsClients.entries()) {
            for (const client of clients) {
                const { session, token, username } = client.owner;

                let message: string | undefined;
                if (session && sessions.has(session)) message = 'Session revoked';
                else if (token && tokens.has(token)) message = 'Token revoked';
                else if (username && usernames.has(username)) message = 'Access revoked';
                else if (!username || !elevated.has(username) || key === username) continue;

                if (client.ws.readyState !== WebSocket.OPEN) continue;

                try {
                    if (message) client.ws.send(JSON.stringify({ type: 'logout', properties: { message } }));
                    client.ws.close();
                } catch (err) {
                    console.error(`Error: Failed to close a revoked WebSocket of ${key}:`, err);
                }
            }
        }
    }

    async eventSet(layerid: number, cron: string | null): Promise<void> {
        if (cron) {
            await this.config.events.add(layerid, cron);
        } else {
            await this.config.events.delete(layerid);
        }
    }

    async featureRefresh(connection: number): Promise<void> {
        this.config.etlEvents.featureRefresh(connection);
    }

    async coreEntitySubmit(entity: string): Promise<void> {
        if (this.config.noconnections) return;

        const client = this.config.conns.get(0);
        if (!client || !isCoreEntitySubmitter(client.config)) return;

        await client.config.submitEntities(client.tak, client.api, { entity });
    }

    async groupSync(): Promise<void> {
        await this.config.groups.sync();
    }

    async geofenceRefresh(): Promise<void> {
        await this.config.geofence.refresh();
    }

    async geofenceStatus(): Promise<GeofenceStatus> {
        return await this.config.geofence.status();
    }
}
