import Err from '@openaddresses/batch-error';
import path from 'node:path';
import ImportControl, { ImportSourceEnum } from '../../common/control/import.js';
import type ConfigStateful from '../config.js';
import Modeler from '@openaddresses/batch-generic';
import { Connection } from '../../common/schema.js';
import { setTimeout as delay } from 'node:timers/promises';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import TAK, { TAKAPI, CoTCache } from '@tak-ps/node-tak';
import CoT, { CoTParser } from '@tak-ps/node-cot';
import type ConnectionConfig from '../../common/connection-config.js';
import { MachineConnConfig, ProfileConnConfig, AdminConnConfig, isCoreEntitySubmitter } from '../../common/connection-config.js';
import { ChatMessageStatus, WebSocket_Event } from '../../common/enums.js';
import ChatControl from '../../common/control/chat.js';
import TAKServerControl from '../../common/control/takserver.js';
import { version } from '../../common/version.js';


/**
 * Chat Receipt CoTs reference an existing message via `chat.messageId` and
 * carry no remarks - they update the delivery status of the original message
 */
const ChatReceiptTypes: Record<string, ChatMessageStatus> = {
    'b-t-f-d': ChatMessageStatus.DELIVERED,
    'b-t-f-r': ChatMessageStatus.READ,
    'b-t-f-p': ChatMessageStatus.PENDING,
    'b-t-f-s': ChatMessageStatus.FAILED,
};

export class ConnectionClient {
    config: ConnectionConfig;
    tak: TAK;
    api: TAKAPI;
    retry: number;
    initial: boolean;

    retrying: boolean;

    secure: boolean;

    /**
     * Set of bitpos integers representing the active channels
     * this connection is currently bound to
     */
    channels: Set<number>;

    /**
     * Set of bitpos integers representing every channel this connection
     * is a member of, active or not
     */
    members: Set<number>;

    channelsLoaded: boolean;

    constructor(
        config: ConnectionConfig,
        tak: TAK,
        api: TAKAPI,
    ) {
        this.tak = tak;
        this.api = api;
        this.config = config;
        this.retry = 0;
        this.initial = true;
        this.retrying = false;
        this.secure = false;
        this.channels = new Set();
        this.members = new Set();
        this.channelsLoaded = false;

        this.tak.setMaxListeners(64);
    }

    get ready(): boolean {
        return this.secure && !this.tak.destroyed;
    }

    /**
     * Refresh the sets of active and member channel bitpos integers
     * by querying the group list API
     */
    async refreshChannels(): Promise<void> {
        try {
            const list = await this.api.Group.list({ useCache: true });
            const active = new Set<number>();
            const members = new Set<number>();
            for (const group of list.data) {
                members.add(group.bitpos);

                if (group.active) {
                    active.add(group.bitpos);
                }
            }
            this.channels = active;
            this.members = members;
            this.channelsLoaded = true;
            console.log(`ok - ${this.config.id} - ${this.config.name} - refreshed channels: [${[...active].join(', ')}]`);
        } catch (err) {
            this.channelsLoaded = false;
            console.error(`not ok - ${this.config.id} - ${this.config.name} - failed to refresh channels: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    async awaitSecure(timeoutMs = 15000): Promise<void> {
        if (this.ready) return;

        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
                cleanup();
                reject(new Err(502, null, 'Timeout awaiting TAK Server connection'));
            }, timeoutMs);

            const onSecure = () => {
                cleanup();
                resolve();
            };

            const cleanup = () => {
                clearTimeout(timer);
                this.tak.removeListener('secureConnect', onSecure);
            };

            this.tak.once('secureConnect', onSecure);
        });
    }

    destroy(): void {
        if (isCoreEntitySubmitter(this.config)) {
            this.config.stopEntities();
        }

        this.tak.destroy();
    }
}

/** Mission chat lives in the Mission's CoT store, never in a profile's direct chats */
function isMissionChat(feat: CoTFeature): boolean {
    if (!feat.properties.chat) return false;
    if (feat.properties.chat.parent === 'DataSyncMissionsList') return true;

    const dest = feat.properties.dest;
    return (Array.isArray(dest) ? dest : dest ? [dest] : []).some((d) => !!d.mission);
}

type CoTFeature = Awaited<ReturnType<typeof CoTParser.to_geojson>>;

/** GeoJSON form of a CoT, shared by every connection that receives the same event */
class EncodedCoT {
    feat: CoTFeature;
    #json?: string;

    constructor(feat: CoTFeature) {
        this.feat = feat;
    }

    get json(): string {
        return this.#json ??= JSON.stringify(this.feat);
    }
}

export const CONNECTION_LINGER_MS = 60000;
export const STATS_INTERVAL_MS = 60000;

export default class ConnectionPool extends Map<number | string, ConnectionClient> {
    config: ConfigStateful;
    importControl: ImportControl;
    chat: ChatControl;
    closed: boolean;
    pending: Map<number | string, Promise<ConnectionClient>>;

    // Connections scheduled for teardown by deleteLater()
    lingering: Map<number | string, ReturnType<typeof setTimeout>>;

    /**
     * In Low Bandwith environments the WebSocket can persist
     * even when the connection is not adequately transferring data
     *
     * A status message is sent every 5 seconds to ensure the client can
     * detect this and notify the user and/or attempt a reconnect
     */
    pingInterval: ReturnType<typeof setInterval>;

    /** Parse cache shared by every TAK connection in the pool */
    cotCache: CoTCache;
    encoded: WeakMap<CoT, Promise<EncodedCoT>>;

    received: number;
    loopDelay: ReturnType<typeof monitorEventLoopDelay>;
    statsInterval: ReturnType<typeof setInterval>;

    constructor(config: ConfigStateful) {
        super();

        this.closed = false;
        this.pending = new Map();
        this.lingering = new Map();
        this.config = config;
        this.importControl = new ImportControl(config);
        this.chat = new ChatControl(config);

        this.pingInterval = setInterval(() => this.sendStatus(), 5000);

        this.pingInterval.unref();

        this.cotCache = new CoTCache();
        this.encoded = new WeakMap();

        this.received = 0;
        this.loopDelay = monitorEventLoopDelay({ resolution: 20 });
        this.loopDelay.enable();

        this.statsInterval = setInterval(() => this.logStats(), STATS_INTERVAL_MS);
        this.statsInterval.unref();
    }

    logStats(): void {
        let clients = 0;
        for (const list of this.config.wsClients.values()) clients += list.length;

        const { hits, misses } = this.cotCache;
        const lookups = hits + misses;

        console.log(`ok - stats - connections: ${this.size}, ws clients: ${clients}, cots: ${this.received}, parse cache: ${hits}/${lookups} hits (${lookups ? Math.round(hits / lookups * 100) : 0}%), loop delay p99: ${(this.loopDelay.percentile(99) / 1e6).toFixed(1)}ms max: ${(this.loopDelay.max / 1e6).toFixed(1)}ms`);

        this.received = 0;
        this.cotCache.hits = 0;
        this.cotCache.misses = 0;
        this.loopDelay.reset();
    }

    /** Convert a CoT to GeoJSON once, however many connections receive it */
    encode(cot: CoT): Promise<EncodedCoT> {
        let encoded = this.encoded.get(cot);

        if (!encoded) {
            encoded = CoTParser.to_geojson(cot, {
                normalize2525: true,
                extensions: true,
            }).then(feat => new EncodedCoT(feat));

            this.encoded.set(cot, encoded);
        }

        return encoded;
    }

    async close(): Promise<void> {
        this.closed = true;

        clearInterval(this.pingInterval);
        clearInterval(this.statsInterval);
        this.loopDelay.disable();
        this.cotCache.clear();

        for (const timer of this.lingering.values()) clearTimeout(timer);
        this.lingering.clear();

        for (const conn of this.values()) {
            conn.destroy();
        }

        this.clear();
    }

    async activeChannels(connection: number | string, fallbackApi?: TAKAPI): Promise<Set<number>> {
        const conn = this.get(connection);
        if (conn?.channels.size) {
            return new Set(conn.channels);
        }

        const api = conn?.api || fallbackApi;
        if (!api) {
            return new Set();
        }

        const channels = new Set(
            (await api.Group.list({ useCache: true })).data
                .filter(group => group.active)
                .map(group => group.bitpos),
        );

        if (conn) {
            conn.channels = channels;
        }

        return channels;
    }

    async loadGeofences(connConfig: ConnectionConfig): Promise<void> {
        try {
            if (this.config.nogeofence || !await this.config.geofence.enabled()) {
                return;
            }

            const geofences = await connConfig.geofences();
            await this.config.geofence.load(connConfig, geofences);
        } catch (err) {
            console.error(`not ok - ${connConfig.id} - ${connConfig.name} - failed to load geofences: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    async refresh() {
        for (const conn of this.keys()) {
            this.delete(conn);
        }

        await this.init();
    }

    /**
     * Page through connections and start a connection for each one
     */
    async init(): Promise<void> {
        const conns: Promise<unknown>[] = [];

        // Create admin connection (connection 0) using server auth profile
        if (this.config.server.connection && this.config.server.auth.cert && this.config.server.auth.key) {
            conns.push(
                this.add(new AdminConnConfig(this.config)).catch((err) => {
                    console.error(`not ok - admin - failed to connect: ${err instanceof Error ? err.message : String(err)}`);
                }),
            );
        }

        if (!this.config.noconnections) {
            const ConnectionModel = new Modeler(this.config.pg, Connection);
            for await (const conn of ConnectionModel.iter()) {
                if (conn.enabled) {
                    conns.push(this.add(new MachineConnConfig(this.config, conn)));
                }
            }
        }

        await Promise.all(conns);
    }

    /** Send the status message to the WebSocket clients of one connection, or of all of them */
    sendStatus(id?: number | string): void {
        try {
            const entries = id === undefined
                ? this.config.wsClients.entries()
                : [[String(id), this.config.wsClients.get(String(id)) || []] as const];

            for (const [key, clients] of entries) {
                for (const client of clients) {
                    const broadcast = client.client?.config instanceof ProfileConnConfig
                        ? this.config.locationArbiter.state(key, client.session)
                        : undefined;
                    client.ws.send(JSON.stringify({
                        type: 'status',
                        data: {
                            version,
                            time: new Date().toISOString(),
                            broadcast,
                        },
                    }));
                }
            }
        } catch (err) {
            console.error('Failed to send status: ', err);
        }
    }

    status(id: number | string): 'live' | 'dead' | 'unknown' {
        const conn = this.get(id);

        if (conn) {
            return conn.tak.open && !conn.tak.destroyed ? 'live' : 'dead';
        } else {
            return 'unknown';
        }
    }

    /**
     * Handle writing a CoT into the ETL Events/WebSocket Clients
     * This is also called externally by the layer/:layer/cot API as CoTs
     * aren't rebroadcast to the submitter by the TAK Server
     */
    async cots(
        conn: ConnectionConfig,
        cots: CoT[],
        opts: { excludeSession?: string } = {},
    ) {
        try {
            if (conn instanceof ProfileConnConfig) {
                for (const cot of cots) {
                    // While I am reluncant to override user-intent, client's don't necessarily
                    // pass archived tags on the following types which lead to a poor experience
                    // on reloads if not present
                    // b-m-r Route COTs
                    if (['b-m-r'].includes(cot.type())) {
                        cot.archived(true);
                    }

                    const encoded = await this.encode(cot);
                    const feat = encoded.feat;

                    const receiptStatus: ChatMessageStatus | undefined = feat.properties && feat.properties.chat
                        ? ChatReceiptTypes[feat.properties.type]
                        : undefined;

                    const missionChat = isMissionChat(feat);

                    const profileChat = conn instanceof ProfileConnConfig && !!feat.properties?.chat && (!!receiptStatus || !missionChat);

                    try {
                        if (conn instanceof ProfileConnConfig && feat.properties && feat.properties.chat && (receiptStatus || !missionChat)) {
                            const source = cot.raw.event.detail?.remarks?._attributes?.source;

                            // Chat Receipts don't contain the original message so they
                            // must never be stored as a message themselves
                            if (receiptStatus) {
                                await this.chat.receiptTAK(String(conn.id), feat, receiptStatus, source);
                            } else {
                                await this.chat.ingestTAK(String(conn.id), feat, source);
                            }
                        } else if (conn instanceof ProfileConnConfig && feat.properties.fileshare) {
                            const file = new URL(feat.properties.fileshare.senderUrl);

                            let name = feat.properties.fileshare.name;
                            const { ext } = path.parse(name);
                            if (!ext) name = name + '.zip';

                            await this.importControl.create({
                                username: String(conn.id),
                                name,
                                source: ImportSourceEnum.PACKAGE,
                                source_id: file.searchParams.get('hash') || undefined,
                            });
                        }
                    } catch (err) {
                        console.error('Failed to save COT: ', err);
                    }

                    const clients = this.config.wsClients.get(String(conn.id)) || [];
                    const envelope = clients.length ? `"connection":${JSON.stringify(conn.id)},"data":${encoded.json}}` : '';

                    for (const client of clients) {
                        if (!client.events.includes(WebSocket_Event.MAP)) continue;
                        if (opts.excludeSession && client.session === opts.excludeSession) continue;

                        if (client.format == 'geojson') {
                            if (profileChat) {
                                // Chatrooms notify their own Members
                                continue;
                            } else if (feat.properties.type.startsWith('t-x')) {
                                client.ws.send(`{"type":"task",${envelope}`);
                            } else if (feat.properties.type.startsWith('b-f-t')) {
                                // File Transfer request/ack - handled via Imports, never a map feature
                                continue;
                            } else {
                                client.ws.send(`{"type":"cot",${envelope}`);
                            }
                        } else {
                            client.ws.send(JSON.stringify({ type: 'cot', connection: conn.id, data: cot.raw }));
                        }
                    }
                }
            }

            if (conn instanceof MachineConnConfig) {
                await this.config.etlEvents.features(conn, cots);
            }
        } catch (err) {
            console.error('Error', err);
        }
    }

    async add(connConfig: ConnectionConfig): Promise<ConnectionClient> {
        if (!connConfig.auth || !connConfig.auth.cert || !connConfig.auth.key) throw new Err(400, null, 'Connection must have auth.cert & auth.key');

        const tracked = this.get(connConfig.id);
        if (tracked) {
            if (this.sameAuth(tracked.config, connConfig)) return tracked;

            // A regenerated certificate must replace the socket - node-tak reconnects
            // with the credentials it was constructed with
            console.log(`ok - ${connConfig.id} - ${connConfig.name} - credentials changed, replacing connection`);
            this.delete(connConfig.id);
        }

        // Ensure 2 concurrent adds for the same connection don't occur
        const existing = this.pending.get(connConfig.id);
        if (existing) return existing;

        const promise = this.#add(connConfig);
        this.pending.set(connConfig.id, promise);

        try {
            return await promise;
        } finally {
            this.pending.delete(connConfig.id);
        }
    }

    async #add(connConfig: ConnectionConfig): Promise<ConnectionClient> {
        let tak: TAK;

        if (this.config.StackName === 'test') {
            tak = await TAK.connect(new URL(this.config.server.url), {
                key: connConfig.auth.key,
                cert: connConfig.auth.cert,
                rejectUnauthorized: false,
                ca: this.config.server.auth.cert,
            }, {
                id: connConfig.id,
                cache: this.cotCache,
                cot: {
                    milsym: {
                        augment: true,
                    },
                },
            });
        } else {
            tak = await TAK.connect(new URL(this.config.server.url), {
                key: connConfig.auth.key,
                cert: connConfig.auth.cert,
            }, {
                id: connConfig.id,
                cache: this.cotCache,
                cot: {
                    milsym: {
                        augment: true,
                    },
                },
            });
        }

        const api = await new TAKServerControl(this.config).asConnection(connConfig);
        const connClient = new ConnectionClient(connConfig, tak, api);
        this.set(connConfig.id, connClient);

        if (!this.config.noconnections && isCoreEntitySubmitter(connConfig)) {
            connConfig.startEntities(tak, api);
        }

        tak.on('cot', async (cot: CoT) => {
            connClient.retry = 0;
            connClient.initial = false;
            this.received++;

            if (cot.type() === 't-x-g-c') {
                await connClient.refreshChannels();
            }

            void this.cots(connConfig, [cot]);
        }).on('secureConnect', async () => {
            connClient.secure = true;

            await connClient.refreshChannels();
            await this.loadGeofences(connConfig);

            // Async event listeners must not leak rejections - the pool may
            // be closed while the subscription query is in flight
            try {
                for (const sub of await connConfig.subscriptions()) {
                    let retry = true;
                    do {
                        try {
                            await api.Mission.subscribe(sub.guid || sub.name, {
                                uid: connConfig.uid(),
                            }, {
                                token: sub.token || undefined,
                            });

                            console.log(`Connection: ${connConfig.id} - Sync: ${sub.name}: Subscribed!`);
                            retry = false;
                        } catch (err) {
                            console.warn(`Connection: ${connConfig.id} (${connConfig.uid()}) - Sync: ${sub.name}: ${err instanceof Error ? err.message : String(err)}`);

                            if (err instanceof Error && err.message.includes('ECONNREFUSED')) {
                                await delay(1000);
                            } else {
                                // We don't retry for unknown issues as it could be the Sync has been remotely deleted and will
                                // retry forwever
                                retry = false;
                            }
                        }
                    } while (retry);
                }
            } catch (err) {
                console.error(`not ok - ${connConfig.id} - ${connConfig.name} - failed to load mission subscriptions: ${err instanceof Error ? err.message : String(err)}`);
            }
        }).on('close', async () => {
            connClient.secure = false;
            console.error(`not ok - ${connConfig.id} - ${connConfig.name} @ close`);
            if (this.isTracked(connClient)) {
                void this.retry(connClient);
            }
        }).on('end', async () => {
            connClient.secure = false;
            console.error(`not ok - ${connConfig.id} - ${connConfig.name} @ end`);
            if (this.isTracked(connClient)) {
                void this.retry(connClient);
            }
        }).on('timeout', async () => {
            connClient.secure = false;
            console.error(`not ok - ${connConfig.id} - ${connConfig.name} @ timeout`);
            if (this.isTracked(connClient)) {
                void this.retry(connClient);
            }
        }).on('error', async (err) => {
            connClient.secure = false;
            console.error(`not ok - ${connConfig.id} - ${connConfig.name} @ error:${err}`);
            if (this.isTracked(connClient)) {
                void this.retry(connClient);
            }
        });

        return connClient;
    }

    /**
     * Determine whether a connection is still managed by the pool.
     */
    private isTracked(connClient: ConnectionClient): boolean {
        return this.get(connClient.config.id) === connClient;
    }

    private sameAuth(a: ConnectionConfig, b: ConnectionConfig): boolean {
        return a.auth.cert === b.auth.cert && a.auth.key === b.auth.key;
    }

    async retry(connClient: ConnectionClient): Promise<void> {
        if (connClient.retrying) {
            console.error(`ok - Not Retrying: ${connClient.config.id} - ${connClient.config.name} - Connection Already Retrying`);
            return;
        } else if (this.closed) {
            console.error(`ok - Not Retrying: ${connClient.config.id} - ${connClient.config.name} - Connection Pool Closed`);
            return;
        }

        connClient.retrying = true;

        const isFirstRetry = connClient.retry === 0;
        const nextRetry = Math.min(connClient.retry + 1, 15);
        const retryms = isFirstRetry ? 0 : Math.min(nextRetry * 1000, 15000);
        connClient.retry = nextRetry;

        console.log(`not ok - ${connClient.config.uid()} - ${connClient.config.name} - retrying in ${retryms}ms`);
        if (retryms > 0) await delay(retryms);

        if (this.closed) {
            console.error(`ok - Not Retrying: ${connClient.config.id} - ${connClient.config.name} - Connection Pool Closed`);
            connClient.retrying = false;
            return;
        }

        if (!this.isTracked(connClient)) {
            console.log('ok - Connection no longer tracked - not retrying');
            connClient.retrying = false;
            return;
        }

        try {
            await connClient.tak.reconnect();
        } catch (err) {
            console.error(`not ok - ${connClient.config.id} - ${connClient.config.name} - reconnect failed: ${err instanceof Error ? err.message : String(err)}`);
            connClient.retrying = false;

            if (!this.closed && this.isTracked(connClient)) {
                await this.retry(connClient);
            }

            return;
        }

        connClient.retrying = false;
    }

    /**
     * Keep a connection alive briefly after its last WebSocket closes - a
     * mobile client returning from the background reconnects within seconds
     * and would otherwise pay for a full TLS handshake every time
     */
    deleteLater(id: number | string, delayMs = CONNECTION_LINGER_MS): void {
        this.keep(id);

        const timer = setTimeout(() => {
            this.lingering.delete(id);
            // The hub seeds an empty client list before auth, so presence alone is not enough
            if ((this.config.wsClients.get(String(id)) || []).length) return;
            this.delete(id);
        }, delayMs);
        timer.unref();

        this.lingering.set(id, timer);
    }

    /**
     * Cancel a pending deleteLater()
     */
    keep(id: number | string): boolean {
        const timer = this.lingering.get(id);
        if (!timer) return false;

        clearTimeout(timer);
        this.lingering.delete(id);
        return true;
    }

    delete(id: number | string): boolean {
        this.keep(id);

        const conn = this.get(id);

        if (conn) {
            conn.destroy();
            super.delete(id);

            if (typeof id === 'number') this.config.etlEvents.featureRefresh(id);

            return true;
        } else {
            return false;
        }
    }
}
