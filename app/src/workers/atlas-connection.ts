/*
* ConnectionStore - Maintain the WebSocket connection with CloudTAK Server
*/

import { stdurl } from '../std.ts';
import type Atlas from './atlas.ts';
import { version } from '../../package.json'
import Chatroom from '../base/chatroom.ts';
import { db, ChatStatusRank, ChatStatus } from '../database.ts';
import TAKNotification, { NotificationType } from '../base/notification.ts';
import { OriginMode } from '../base/cot.ts';
import { WorkerMessageType } from '../utils/events.ts';
import type { SyncTriggerReason, SyncTriggerBody } from '../utils/events.ts';
import type { SyncEvent } from './atlas-sync.ts';
import type { Feature, Import, ChatEvent, Chatroom as APIChatroom } from '../types.ts';
import { storeChat } from '../base/chatroom-chats.ts';

const RECONNECT_BACKOFF_STEP_MS = 5000;
const RECONNECT_BACKOFF_MAX_MS = 30000;
// Mobile devices flap between interfaces on resume - coalesce the burst
const SYNC_TRIGGER_DEBOUNCE_MS = 1000;
// A socket can stay open while the path under it stops passing packets (NAT
// change, network switch, satellite or cellular dead spot) and the OS only
// notices after its TCP timeout, which can take minutes. A ping with a reply
// deadline detects that sooner. Any inbound message counts as a reply, so
// traffic that is already flowing never needs the pong, and the deadline
// leaves room for several round trips on a high-latency link.
const HEARTBEAT_INTERVAL_MS = 25000;
const HEARTBEAT_TIMEOUT_MS = 15000;

export default class AtlasConnection {
    atlas: Atlas;

    isDestroyed: boolean;
    isOpen: boolean;
    hasConnected: boolean;

    // Device network status: forwarded from the main thread on native, the
    // worker's own online/offline events on the web
    isOnline: boolean;

    // Halts reconnection until the user logs in again
    authFailure: boolean;

    ws: WebSocket | undefined;
    reconnectAttempts: number;

    version: string;

    private reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    private heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
    private heartbeatDeadline: ReturnType<typeof setTimeout> | undefined;
    private heartbeatSentAt: number;
    private heartbeatPaused: boolean;

    private connection: string | undefined;
    private syncTimer: ReturnType<typeof setTimeout> | undefined;
    private syncReason: SyncTriggerReason | undefined;
    private syncListeners: Set<(reason: SyncTriggerReason) => void>;

    constructor(atlas: Atlas) {
        this.atlas = atlas;

        this.isDestroyed = false;
        this.isOpen = false;
        this.hasConnected = false;
        this.authFailure = false;
        this.ws = undefined;
        this.reconnectAttempts = 0;

        this.version = version;

        this.reconnectTimer = undefined;

        this.heartbeatTimer = undefined;
        this.heartbeatDeadline = undefined;
        this.heartbeatSentAt = 0;
        this.heartbeatPaused = false;

        this.isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
        this.connection = undefined;
        this.syncTimer = undefined;
        this.syncReason = undefined;
        this.syncListeners = new Set();

        self.addEventListener('online', () => this.setOnline(true));
        self.addEventListener('offline', () => this.setOnline(false));
    }

    /**
     * Apply a device network status change. Coming back online skips the
     * remaining reconnect backoff and fires a sync trigger.
     */
    setOnline(online: boolean): void {
        if (this.isOnline === online) return;
        this.isOnline = online;

        if (!online) return;

        if (this.reconnectTimer !== undefined && this.connection && !this.isDestroyed && !this.authFailure) {
            this.clearReconnectTimer();
            this.connect(this.connection);
        }

        this.triggerSync('network');
    }

    /**
     * Subscribe within the worker to sync triggers. The BroadcastChannel does
     * not deliver a message to the context that posted it, so worker-side
     * consumers register here instead.
     */
    onSync(listener: (reason: SyncTriggerReason) => void): () => void {
        this.syncListeners.add(listener);
        return () => {
            this.syncListeners.delete(listener);
        };
    }

    private triggerSync(reason: SyncTriggerReason): void {
        // A socket open is the stronger signal and wins inside the window
        if (this.syncReason !== 'connection') this.syncReason = reason;

        if (this.syncTimer !== undefined) return;

        this.syncTimer = setTimeout(() => {
            this.syncTimer = undefined;

            const fired = this.syncReason ?? reason;
            this.syncReason = undefined;

            if (this.isDestroyed) return;

            this.atlas.postMessage({
                type: WorkerMessageType.Sync_Trigger,
                body: { reason: fired } satisfies SyncTriggerBody
            });

            for (const listener of this.syncListeners) {
                try {
                    listener(fired);
                } catch (err) {
                    console.error('Sync trigger listener failed', err);
                }
            }
        }, SYNC_TRIGGER_DEBOUNCE_MS);
    }

    private clearSyncTimer(): void {
        if (this.syncTimer !== undefined) {
            clearTimeout(this.syncTimer);
            this.syncTimer = undefined;
        }
        this.syncReason = undefined;
    }

    // COTs are submitted to pending and picked up by the partial update code every .5s
    connect(connection: string) {
        this.isDestroyed = false;
        this.authFailure = false;
        this.connection = connection;
        this.clearReconnectTimer();

        const url = stdurl('/api');
        url.searchParams.set('format', 'geojson');
        url.searchParams.set('connection', connection);
        url.searchParams.set('token', this.atlas.token);
        if (this.atlas.sessionLabel) url.searchParams.set('label', this.atlas.sessionLabel);

        if (self.location.protocol === 'http:') {
            url.protocol = 'ws:';
        } else {
            url.protocol = 'wss:';
        }

        // Any socket still open is superseded - its close handler sees it is
        // no longer this.ws and stays quiet
        const previous = this.ws;
        const ws = new WebSocket(url);
        this.ws = ws;
        this.stopHeartbeat();
        if (previous) previous.close();

        // A socket that closes without ever opening was rejected during the
        // HTTP upgrade (401) or never reached the server
        let opened = false;

        ws.addEventListener('open', () => {
            if (ws !== this.ws) return;

            opened = true;
            this.reconnectAttempts = 0;

            this.atlas.postMessage({ type: WorkerMessageType.Connection_Open });
            this.isOpen = true;
            this.startHeartbeat();
            this.triggerSync('connection');

            // Sync events broadcast while this client was disconnected are
            // lost (there is no replay), so any reconnect must trigger a full
            // resync or the client silently drifts until the next page load
            if (this.hasConnected && this.atlas.sync.started) {
                this.atlas.sync.fullSync().catch((err: unknown) => {
                    console.error('Failed to resync after reconnect', err);
                });
            }

            this.hasConnected = true;
        });

        ws.addEventListener('error', (err) => {
            console.error(err);
        });

        ws.addEventListener('close', () => {
            // A socket superseded by a newer connect() must not touch state or
            // spawn another connection - that's how reconnect loops multiply
            if (ws !== this.ws) return;

            this.handleSocketClosed(connection, opened);
        });

        ws.addEventListener('message', async (msg) => {
            // Any message proves the path works, not only the pong
            if (ws === this.ws) this.clearHeartbeatDeadline();

            try {
            const body = JSON.parse(msg.data) as {
                type: string;
                connection: number | string;
                data: unknown
            };

            if (body.type === 'Error') {
                const err = body as unknown as {
                    properties: { message: string }
                };

                if (/unauthorized|jwt expired|invalid token|no auth/i.test(err.properties.message)) {
                    this.handleAuthFailure(err.properties.message);
                    return;
                }

                console.warn('Warning: Validation Error: received Error from WebSocket:', JSON.stringify(body));
                throw new Error(err.properties.message);
            } else if (body.type === 'logout') {
                this.handleRevoked((body as unknown as { properties?: { message?: string } }).properties?.message || 'Session revoked');
                return;
            } else if (body.type === 'import') {
                const imp = (body as unknown as {
                    properties: Import
                }).properties;

                await TAKNotification.create(
                    NotificationType.Import,
                    `Import ${imp.status}`,
                    `${imp.name} has been updated to status: ${imp.status}`,
                    `/menu/imports/${imp.id}`,
                    true
                );
            } else if (body.type === 'cot') {
                const feat = body.data as Feature;

                // File Transfer request/ack - never a map feature
                if (feat.properties.type.startsWith('b-f-t')) return;

                await this.atlas.db.add(feat);

                if ([
                    'b-a',
                    'b-a-o-tbl',
                    'b-a-o-pan',
                    'b-a-o-opn'
                ].includes(feat.properties.type)) {
                    const alertUrl = `/cot/${feat.id}`;
                    if (!await TAKNotification.existsByUrl(alertUrl)) {
                        await TAKNotification.create(
                            NotificationType.Alert,
                            `${feat.properties.callsign} Created`,
                            '',
                            alertUrl,
                            true
                        );
                    }
                } else if ([
                    'b-r-f-h-c'
                ].includes(feat.properties.type)) {
                    await TAKNotification.create(
                        NotificationType.Medical,
                        `New CASEVAC`,
                        `A CASEVAC has been requested for ${feat.properties.callsign}.`,
                        `/cot/${feat.id}`,
                        true
                    );
                }
            } else if (body.type === 'task') {
                const task = body.data as Feature;

                if (task.properties.type.startsWith('t-x-m-c')) {
                    if (task.properties.type === 't-x-m-c-l' && task.properties.mission) {
                        await TAKNotification.create(
                            NotificationType.Mission,
                            `${task.properties.mission.name} Log Entry`,
                            'Log Entry Added or Modified',
                            `/menu/missions/${task.properties.mission.guid}/logs`,
                            true
                        );
                    } else if (
                        task.properties.type === 't-x-m-c'
                        && task.properties.mission?.missionChanges?.length === 1
                        && task.properties.mission?.missionChanges?.[0].contentResource?.name
                    ) {
                        if (task.properties.mission.missionChanges[0].type === 'ADD_CONTENT') {
                            await TAKNotification.create(
                                NotificationType.Mission,
                                `${task.properties.mission.name} File Added`,
                                `File ${task.properties.mission.missionChanges[0].contentResource.name}`,
                                `/menu/missions/${task.properties.mission.guid}/content`,
                                true
                            );
                        } else if (task.properties.mission.missionChanges[0].type === 'REMOVE_CONTENT') {
                            await TAKNotification.create(
                                NotificationType.Mission,
                                `${task.properties.mission.name} File Removed`,
                                `File ${task.properties.mission.missionChanges[0].contentResource.name}`,
                                `/menu/missions/${task.properties.mission.guid}/content`,
                                true
                            );
                        }
                    }

                    // Mission Change Tasking
                    await this.atlas.db.subChange(task);
                } else if (task.properties.type === 't-x-d-d') {
                    const forcedelete = task.properties.forcedelete === true;

                    for (const link of task.properties.links || []) {
                        if (!link.uid) continue;

                        const cot = await this.atlas.db.get(link.uid);

                        if (!cot) continue;

                        // Don't allow remote access to a Data Sync Mission (Priv. Escalation)
                        if (cot.origin.mode === OriginMode.MISSION) {
                            console.warn(`Ignoring t-x-d-d for ${link.uid} as it originates from a Mission`);
                            continue;
                        }

                        if (forcedelete) {
                            await this.atlas.db.remove(link.uid);
                        } else {
                            await cot.update({
                                properties: {
                                    ...cot.properties,
                                    stale: new Date().toISOString()
                                }
                            });
                        }
                    }
                } else if (task.properties.type === 't-x-m-n' && task.properties.mission) {
                    await TAKNotification.create(
                        NotificationType.Mission,
                        `${task.properties.mission.name} Created`,
                        '',
                        `/menu/missions/${task.properties.mission.guid}`,
                        true
                    );
                } else if (task.properties.type === 't-x-m-i' && task.properties.mission && task.properties.mission.type === 'INVITE') {
                    this.atlas.postMessage({
                        type: WorkerMessageType.Mission_Invite,
                        body: task.properties.mission
                    });
                } else if (task.properties.type === 't-x-m-r' && task.properties.mission) {
                    // TAK Server tells us our role on a Mission was changed by an owner
                    await this.atlas.db.subChange(task);
                } else if (task.properties.type === 't-x-g-c') {
                    this.atlas.postMessage({
                        type: WorkerMessageType.Channel_Change
                    });
                } else {
                    console.warn('Unknown Task', JSON.stringify(task));
                }
            } else if (body.type === 'chatroom:message' || body.type === 'chatroom:message:update') {
                const event = body.data as ChatEvent;
                const message = event.message;

                if (!await db.chatroom.get(event.chatroom.id)) await Chatroom.from(event.chatroom.id);

                // A message already stored is a redelivery or a change - not a new message
                const created = await storeChat(message);

                if (created && body.type === 'chatroom:message') {
                    const incoming = message.sender_uid !== this.atlas.profile.uid();

                    await db.chatroom.where('id').equals(event.chatroom.id).modify(local => {
                        if (message.created > local.updated) local.updated = message.created;
                        if (incoming) local.unread = (local.unread || 0) + 1;
                    });

                    if (incoming && !event.chatroom.muted) {
                        await TAKNotification.create(
                            NotificationType.Chat,
                            'New Chat Message',
                            event.chatroom.type === 'direct'
                                ? `${message.sender_callsign} says: ${message.body}`
                                : `${message.sender_callsign} in ${event.chatroom.name} says: ${message.body}`,
                            `/menu/chats/${event.chatroom.id}`,
                            true
                        );
                    }
                }
            } else if (body.type === 'chat') {
                // The form of `chatroom:message` sent for CloudTAK <= 14.0 clients
            } else if (body.type === 'chatroom') {
                await Chatroom.store(body.data as APIChatroom);
            } else if (body.type === 'chatroom:delete') {
                const { id } = body.data as { id: string };

                await Chatroom.forget([id]);
            } else if (body.type === 'chat:receipt') {
                const receipt = body.data as {
                    messageId: string;
                    status: ChatStatus;
                    chatroom?: string;
                    created?: string;
                };

                if (receipt.messageId && ChatStatusRank[receipt.status] !== undefined) {
                    const progress = (chat: { status?: ChatStatus, created?: string }) => {
                        // Mission Chat sorts by created - adopt the server-assigned timestamp so
                        // ordering doesn't depend on the local clock that stamped the optimistic copy
                        if (receipt.created) {
                            chat.created = receipt.created;
                        }

                        if (ChatStatusRank[receipt.status] > ChatStatusRank[chat.status ?? ChatStatus.Sending]) {
                            chat.status = receipt.status;
                        }
                    };

                    await db.subscription_chat
                        .where('id')
                        .equals(receipt.messageId)
                        .modify(progress);
                }
            } else if (body.type === 'status') {
                const status = body.data as { version: string; broadcast?: { active: boolean; by?: string } };

                if (status.broadcast) {
                    this.atlas.broadcastStandby = !status.broadcast.active;
                    this.atlas.postMessage({
                        type: WorkerMessageType.Broadcast_State,
                        body: { standbyFor: status.broadcast.active ? null : (status.broadcast.by || 'another device') }
                    });
                }

                if (this.version !== status.version) {
                    console.log(`Version change detected: ${this.version} -> ${status.version}`);
                    this.version = status.version;
                    this.atlas.postMessage({ type: WorkerMessageType.Version_Change });
                }
            } else if (body.type === 'sync') {
                // Another of the user's connected clients mutated a data type
                // via the API - trigger a targeted sync in AtlasSync
                await this.atlas.sync.event(body.data as SyncEvent);
            } else if (body.type === 'connected') {
                // Server has finished registering the WebSocket client - no client action needed
            } else if (body.type === 'pong') {
                // Heartbeat reply - the deadline was already cleared above
            } else {
                console.log('UNKNOWN', body.data);
            }
            } catch (err) {
                console.warn('Error handling WebSocket message:', err);
            }
        });
    }

    private handleSocketClosed(connection: string, opened: boolean): void {
        this.stopHeartbeat();
        this.atlas.postMessage({ type: WorkerMessageType.Connection_Close });
        this.isOpen = false;

        if (this.isDestroyed || this.authFailure) return;

        void this.scheduleReconnect(connection, opened);
    }

    /**
     * Ping the server every HEARTBEAT_INTERVAL_MS while the socket is open
     * and the app is in the foreground.
     */
    private startHeartbeat(): void {
        this.stopHeartbeat();
        if (this.heartbeatPaused) return;
        this.heartbeatTimer = setTimeout(() => this.heartbeat(), HEARTBEAT_INTERVAL_MS);
    }

    private heartbeat(): void {
        this.heartbeatTimer = undefined;

        const ws = this.ws;
        if (!ws || ws.readyState !== WebSocket.OPEN || this.heartbeatPaused) return;

        this.heartbeatSentAt = Date.now();

        try {
            ws.send(JSON.stringify({ type: 'ping' }));
        } catch (err) {
            console.warn('Failed to send heartbeat ping:', err);
        }

        if (this.heartbeatDeadline === undefined) {
            this.heartbeatDeadline = setTimeout(() => this.heartbeatExpired(ws), HEARTBEAT_TIMEOUT_MS);
        }

        this.heartbeatTimer = setTimeout(() => this.heartbeat(), HEARTBEAT_INTERVAL_MS);
    }

    private heartbeatExpired(ws: WebSocket): void {
        this.heartbeatDeadline = undefined;
        if (ws !== this.ws || this.heartbeatPaused) return;

        // A deadline that fires far later than set means the device slept,
        // and the reply is likely still queued - ping again instead of judging
        if (Date.now() - this.heartbeatSentAt > HEARTBEAT_TIMEOUT_MS * 2) {
            this.stopHeartbeat();
            this.heartbeat();
            return;
        }

        console.warn(`No message from the server for ${HEARTBEAT_TIMEOUT_MS}ms after a ping, reconnecting`);

        // Closing a dead socket can take as long as the OS TCP timeout to be
        // reported, so treat it as closed now and ignore its late close event
        this.ws = undefined;
        try {
            ws.close();
        } catch {
            // Already closed
        }

        if (this.connection) this.handleSocketClosed(this.connection, true);
    }

    private clearHeartbeatDeadline(): void {
        if (this.heartbeatDeadline !== undefined) {
            clearTimeout(this.heartbeatDeadline);
            this.heartbeatDeadline = undefined;
        }
    }

    private stopHeartbeat(): void {
        if (this.heartbeatTimer !== undefined) {
            clearTimeout(this.heartbeatTimer);
            this.heartbeatTimer = undefined;
        }
        this.clearHeartbeatDeadline();
    }

    /** The app moved to the background: the heartbeat does not run there */
    pauseHeartbeat(): void {
        this.heartbeatPaused = true;
        this.stopHeartbeat();
    }

    /** Back in the foreground: check the socket now, it may have died meanwhile */
    resumeHeartbeat(): void {
        this.heartbeatPaused = false;
        if (!this.isOpen) return;
        this.stopHeartbeat();
        this.heartbeat();
    }

    private async scheduleReconnect(connection: string, opened: boolean): Promise<void> {
        if (!opened && await this.isAuthRejected()) {
            this.handleAuthFailure('WebSocket upgrade rejected: session is no longer valid');
            return;
        }

        this.reconnectAttempts++;
        const delay = Math.min(this.reconnectAttempts * RECONNECT_BACKOFF_STEP_MS, RECONNECT_BACKOFF_MAX_MS);

        this.clearReconnectTimer();
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = undefined;
            if (this.isDestroyed || this.authFailure) return;
            this.connect(connection);
        }, delay);
    }

    private async isAuthRejected(): Promise<boolean> {
        try {
            const res = await fetch(stdurl('/api/login'), {
                headers: { Authorization: `Bearer ${this.atlas.token}` }
            });

            return res.status === 401;
        } catch {
            // Network failure - the server is unreachable, not rejecting us
            return false;
        }
    }

    private handleAuthFailure(message: string): void {
        if (this.authFailure) return;
        this.authFailure = true;

        console.error(`WebSocket auth failure: ${message}`);

        this.clearReconnectTimer();

        // The worker cannot clear stored credentials or navigate - the main
        // thread must route the user to login
        this.atlas.postMessage({
            type: WorkerMessageType.Connection_AuthFailure,
            body: { message }
        });
    }

    /**
     * The server terminated this login session - the main thread must log out
     */
    private handleRevoked(message: string): void {
        if (this.authFailure) return;
        this.authFailure = true;

        console.warn(`WebSocket session revoked: ${message}`);

        this.clearReconnectTimer();

        this.atlas.postMessage({
            type: WorkerMessageType.Connection_Revoked,
            body: { message }
        });
    }

    private clearReconnectTimer(): void {
        if (this.reconnectTimer !== undefined) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = undefined;
        }
    }

    destroy() {
        this.isDestroyed = true;

        this.clearReconnectTimer();
        this.clearSyncTimer();
        this.stopHeartbeat();

        if (this.ws) {
            this.ws.close();
        }
    }


    /** Ask to become the location broadcaster of the user */
    claimBroadcast(): void {
        if (!this.sendCOT({}, 'broadcast:claim')) return;

        // The claim takes effect on this session's next fix
        this.atlas.profile.sendStandbyFix();
    }

    /** @returns false if the WebSocket was not open and nothing was sent */
    sendCOT(data: object, type = 'cot'): boolean {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
        this.ws.send(JSON.stringify({ type, data }));
        return true;
    }

}
