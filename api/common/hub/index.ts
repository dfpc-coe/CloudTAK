import { createHash } from 'node:crypto';
import { Type } from '@sinclair/typebox';
import type CoT from '@tak-ps/node-cot';
import type { WebSocket_Event } from '../enums.js';
import type { Channel } from '../control/tak-channels.js';
import type { GeofenceStatus } from '../../stateful/lib/connection-geofence.js';

export type ConnStatus = 'live' | 'dead' | 'unknown';

export type PoolSummary = {
    dead: number;
    live: number;
    unknown: number;
};

export type PresenceMap = Record<string, {
    active: boolean;
    sessions: string[];
}>;

/** Who opened a WebSocket - the token is held as its tokenHash */
export type WebSocketOwner = {
    username?: string;
    session?: string;
    token?: string;
};

/**
 * WebSockets to close: any opened by one of the login sessions, token hashes or users.
 * `elevated` users keep the WebSockets of their own profile and lose every other
 */
export type WebSocketRevoke = {
    sessions?: string[];
    tokens?: string[];
    usernames?: string[];
    elevated?: string[];
};

export function tokenHash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

// TypeBox equivalents of the wire types above, used by the hub RPC routes
// (stateful/routes/) to validate and document the internal API

export const ConnStatusSchema = Type.String({
    enum: ['live', 'dead', 'unknown'],
});

export const PoolSummarySchema = Type.Object({
    dead: Type.Integer(),
    live: Type.Integer(),
    unknown: Type.Integer(),
});

export const PresenceMapSchema = Type.Record(Type.String(), Type.Object({
    active: Type.Boolean(),
    sessions: Type.Array(Type.String()),
}));

export const GeofenceStatusSchema = Type.Object({
    state: Type.String({
        enum: ['disabled', 'disconnected', 'connecting', 'connected', 'reconnecting', 'error', 'closing'],
    }),
    enabled: Type.Boolean(),
    configured: Type.Boolean(),
    connected: Type.Boolean(),
    url: Type.String(),
    reconnectAttempts: Type.Integer(),
    lastError: Type.Optional(Type.String()),
});

export type SubmitCotsRequest = {
    connection: number | string;
    cots: CoT[];
    write?: boolean;
    broadcast?: boolean;
    ensureProfile?: boolean;
    ifPooled?: boolean;

    /** Reject unless the CoTs were written to a TAK connection that is ready for them */
    confirm?: boolean;

    /** The CoTs are the user's own position, forwarded only from their broadcaster session */
    selfLocation?: {
        session?: string;
        source: 'gps' | 'manual' | 'none';
        accuracy?: number | null;
    };
};

export interface HubClient {
    connectionSync(id: number, opts?: { force?: boolean; deleted?: boolean }): Promise<ConnStatus>;

    /**
     * Drop a pooled profile connection so the next WebSocket or CoT submission
     * rebuilds it from the profile's current certificate
     */
    profileSync(username: string): Promise<void>;

    connectionStatus(ids: Array<number | string>): Promise<Record<string, ConnStatus>>;

    /**
     * Every channel cached on a pooled connection, active or not, or null when
     * the connection is not pooled or its channel list has not loaded yet
     */
    connectionChannels(id: number | string): Promise<Channel[] | null>;

    connectionSummary(): Promise<PoolSummary>;

    serverRefresh(opts?: { refreshAll?: boolean }): Promise<ConnStatus>;

    submitCots(req: SubmitCotsRequest): Promise<void>;

    wsNotify(key: string, payload: unknown, excludeSession?: string, event?: WebSocket_Event): Promise<void>;

    wsPresence(keys: string[]): Promise<PresenceMap>;

    wsRevoke(revoke: WebSocketRevoke): Promise<void>;

    eventSet(layerid: number, cron: string | null): Promise<void>;

    featureRefresh(connection: number): Promise<void>;

    coreEntitySubmit(entity: string): Promise<void>;

    groupSync(): Promise<void>;

    geofenceRefresh(): Promise<void>;

    geofenceStatus(): Promise<GeofenceStatus>;
}
