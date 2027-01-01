import Dexie, { liveQuery as dexieLiveQuery, RangeSet, type EntityTable, type Observable } from 'dexie';
import { withTimeout, TimeoutError } from './utils/async.ts';
import type {
    Feature,
    GroupChannel,
    Mission,
    MissionRole,
    MissionChange,
    MissionLayer,
    MissionLog,
    Contact,
    Plugin,
    Server,
    ProfileFile,
    ProfileOverlayList
} from './types.ts';

export interface DBIcon {
    /** Maplibre image id, e.g. "<iconsetUid>:<icon-path-without-extension>" */
    name: string;
    /** Server row id, absent on rows cached before it was mirrored */
    id?: number;
    iconset: string;
    path: string;
    type2525b: string | null;
    updated: string;
    data: Blob;
}

/**
 * Stored form of an icon. WebKit scans its blob tables on every record
 * overwrite or delete in a database that holds Blobs, so images are kept as bytes
 */
export type DBIconRow = Omit<DBIcon, 'data'> & {
    data: ArrayBuffer | Blob;
    mime?: string;
};

export interface DBFeature {
    id: string;
    path: string;
    properties: Feature["properties"];
    geometry: Feature["geometry"];
    /** false while a local create/edit awaits confirmation from the API */
    synced?: boolean;
    /** Tombstone for a local delete awaiting confirmation from the API */
    deleted?: boolean;
    attempts?: number;
    error?: string;
}

export interface DBBreadcrumb {
    id: string;          // `${uid}.track`
    uid: string;         // the source CoT UID being tracked
    path: string;
    callsign: string;
    color?: string;
    /** @deprecated Trails are built from `feature_history` points - only populated by rows written before v13.115 */
    coordinates?: number[][];
    live: boolean;       // whether live breadcrumb recording is currently enabled
}

export enum FeatureHistorySource {
    /** Written by live breadcrumb recording as the CoT updated */
    Live = 'live',
    /** Loaded from the TAK Server CoT history */
    History = 'history',
    /**
     * The user's own position as the device recorded it by itself - copied
     * from the native location log, which keeps recording while the WebView
     * is suspended. Kept so the reports a TAK Server missed can be sent from
     * them, and only drawn while the user's own trail is live.
     */
    Device = 'device',
}

/**
 * A single CoT report at a point in time - the discrete points a breadcrumb
 * trail is drawn from, each keeping the properties the CoT carried then
 */
export interface DBFeatureHistory {
    /** `${uid}@${time}` so a report loaded twice overwrites itself */
    id: string;
    uid: string;
    /** Report time as epoch milliseconds */
    time: number;
    callsign: string;
    type: string;
    path: string;
    source: FeatureHistorySource;
    properties: Feature["properties"];
    geometry: Feature["geometry"];
}

export interface DBChatroomMember {
    uid: string;
    callsign: string;
    role: 'owner' | 'member';
    // The Member is a user of this CloudTAK Server
    local: boolean;
}

export interface DBChatroom {
    id: string;
    type: 'direct' | 'group' | 'broadcast';
    name: string;
    role: 'owner' | 'member';
    muted: boolean;
    members: Array<DBChatroomMember>;
    created: string;
    updated: string;
    unread?: number;
    last_read: string | null;
    // `updated` of the newest Message already stored locally
    synced?: string;
}

/**
 * Delivery status of a chat message sent by the current user
 * - sending: submitted locally but not yet confirmed by the CloudTAK Server
 * - sent: received by the CloudTAK/TAK Server
 * - pending/failed/delivered/read: reported by the recipient's client via
 *   b-t-f-p/s/d/r Chat Receipt CoTs
 */
export enum ChatStatus {
    Sending = 'sending',
    Sent = 'sent',
    Pending = 'pending',
    Failed = 'failed',
    Delivered = 'delivered',
    Read = 'read',
}

// A chat status can only move forward - a late "delivered" receipt must not downgrade "read"
export const ChatStatusRank: Record<ChatStatus, number> = {
    [ChatStatus.Sending]: 0,
    [ChatStatus.Sent]: 1,
    [ChatStatus.Pending]: 2,
    [ChatStatus.Failed]: 3,
    [ChatStatus.Delivered]: 4,
    [ChatStatus.Read]: 5
};

export interface DBChatroomChat {
    id: string;
    chatroom: string;
    sender: string;
    sender_uid: string;
    message: string;
    created: string;
    updated?: string;
    status?: ChatStatus;
    reply_to?: string | null;
    edited?: string | null;
    deleted?: string | null;
    reactions?: Array<{ emoji: string; uids: Array<string> }>;
}

export interface DBIconset {
    uid: string;
    created: string;
    updated: string;
    version: number;
    name: string;
    username: string | null;
    username_internal: boolean;
    default_group: string | null;
    default_friendly: string | null;
    default_hostile: string | null;
    default_neutral: string | null;
    default_unknown: string | null;
    skip_resize: boolean;
    /** version/updated of the iconset whose icons are cached in db.icon */
    icons_version?: number;
    icons_updated?: string;
}

export type DBOverlay = ProfileOverlayList["items"][number];

export type DBProfileFileOffline = {
    backend: 'opfs' | 'native';
    state: 'pending' | 'complete';
    /** Bytes on disk once complete */
    size: number;
    started: number;
};

/** Profile asset metadata retained for files downloaded for offline use */
export type DBProfileFile = ProfileFile & {
    offline?: DBProfileFileOffline;
};

export interface DBFilter {
    id: string;
    external: string;
    name: string;
    source: string;
    internal: boolean;
    query: string;
}

export enum NotificationType {
    Contact = 'Contact',
    Import = 'Import',
    Alert = 'Alert',
    Medical = 'Medical',
    Mission = 'Mission',
    Chat = 'Chat'
}

export interface DBNotification {
    id: string;
    type: NotificationType;
    name: string;
    body: string;
    url: string;
    toast: boolean;
    read: boolean;
    created: string;
}

export interface DBKV {
    key: string;
    value: string;
}

export interface DBVideo {
    id: string;
    created: string;
    updated: string;
    lease: number;
    username: string;
}

export interface DBSubscriptionFeature {
    id: string;
    path: string;
    mission: string;
    properties: Feature["properties"];
    geometry: Feature["geometry"];
    /** False while a local change has not been confirmed by the server */
    synced: boolean;
    /** Tombstone for a local delete that has not been confirmed by the server */
    deleted: boolean;
    attempts: number;
    error?: string;
}

export interface DBSubscriptionLayer {
    uid: string;
    mission: string;
    layer: MissionLayer;
}

export interface DBSubscriptionContent {
    uid: string;
    mission: string;
    timestamp: string;
    creatorUid?: string;
    keywords: string[];
    name: string;
    hash: string;
    submissionTime: string;
    size: number;
    mimeType?: string;
    submitter?: string;
    expiration: number;
}

export interface DBSubscriptionChanges extends MissionChange {
    id?: number;
    mission: string;
}

export interface DBSubscriptionChat {
    id: string;
    mission: string;
    chatroom: string;
    sender: string;
    sender_uid: string;
    message: string;
    created: string;
    unread: boolean;
    status?: ChatStatus;
}

export interface DBSubscription {
    guid: string;
    name: string;
    meta: Mission;
    role: MissionRole;
    token?: string;

    dirty: boolean;
    subscribed: boolean;
}

export interface DBSubscriptionLog extends MissionLog {
    mission: string;
    read: boolean;
}

export interface DBMissionTemplate {
    id: string;
    name: string;
    icon: string;
    description: string;
    created: string;
    updated: string;
}

export interface DBMissionTemplateLog {
    id: string;
    template: string;
    name: string;
    icon?: string | null;
    description: string;
    created: string;
    updated: string;
    schema: unknown;
    keywords: string[];
}

export interface DBProfileConfig {
    key: string;
    value: unknown;
}

export interface DBConfig {
    key: string;
    value: unknown;
}

export interface DBServer extends Server {
    _id: string;
}

export interface DBCache {
    key: string;
    updated: number;
}

/** Human readable name for a CoT type or MIL-STD-2525 SIDC */
export interface DBTaxonomy {
    type: string;
    name: string;
    desc: string;
}

export interface DBSprite {
    /** Sprite id, e.g. 'default' */
    id: string;
    updated: number;
    /** MapLibre sprite layout JSON */
    json: Record<string, unknown>;
    /** Spritesheet PNG bytes - never a Blob, see {@link DBIconRow} */
    image: ArrayBuffer;
}

export type DatabaseType = Dexie & {
    icon: EntityTable<DBIconRow, 'name'>,
    iconset: EntityTable<DBIconset, 'uid'>,
    overlay: EntityTable<DBOverlay, 'id'>,
    sprite: EntityTable<DBSprite, 'id'>,
    group: EntityTable<GroupChannel, 'name'>,
    video: EntityTable<DBVideo, 'id'>,
    filter: EntityTable<DBFilter, 'id'>,
    feature: EntityTable<DBFeature, 'id'>,
    breadcrumb: EntityTable<DBBreadcrumb, 'id'>,
    feature_history: EntityTable<DBFeatureHistory, 'id'>,
    chatroom: EntityTable<DBChatroom, 'id'>,
    chatroom_chats: EntityTable<DBChatroomChat, 'id'>,
    notification: EntityTable<DBNotification, 'id'>,
    subscription: EntityTable<DBSubscription, 'guid'>,
    subscription_contents: EntityTable<DBSubscriptionContent, 'uid'>,
    subscription_changes: EntityTable<DBSubscriptionChanges, 'id'>,
    server: EntityTable<DBServer, '_id'>,
    subscription_log: EntityTable<DBSubscriptionLog, 'id'>,
    subscription_feature: EntityTable<DBSubscriptionFeature, 'id'>,
    subscription_chat: EntityTable<DBSubscriptionChat, 'id'>,
    subscription_layer: EntityTable<DBSubscriptionLayer, 'uid'>,
    mission_template: EntityTable<DBMissionTemplate, 'id'>,
    mission_template_log: EntityTable<DBMissionTemplateLog, 'id'>,
    kv: EntityTable<DBKV, 'key'>,
    profile: EntityTable<DBProfileConfig, 'key'>,
    profile_file: EntityTable<DBProfileFile, 'id'>,
    config: EntityTable<DBConfig, 'key'>,
    cache: EntityTable<DBCache, 'key'>,
    contact: EntityTable<Contact, 'uid'>,
    taxonomy: EntityTable<DBTaxonomy, 'type'>,
    plugin: EntityTable<Plugin, 'id'>
};

// Dexie's default result cache deep-clones every live query delivery on the
// main thread, which stalls input once tables hold thousands of rows
export const db = new Dexie('CloudTAK', { cache: 'disabled' }) as DatabaseType;

db.version(4).stores({
    kv: 'key',

    server: '_id',
    group: 'name, active',

    sprite: 'id',
    icon: 'name, iconset',
    iconset: 'uid, name',
    overlay: 'id, name, mode, mode_id',

    filter: 'id, external',
    video: 'id, username',
    feature: 'id, path',
    profile: 'key',
    profile_file: 'id, name, path',
    contact: 'uid, callsign',
    config: 'key',
    cache: 'key',

    breadcrumb: 'id, uid, live',

    chatroom: 'id',
    chatroom_chats: 'id, chatroom',

    notification: 'id, type, name, body, url, created, toast, read',

    subscription: 'guid, name',
    subscription_log: 'id, [mission+id]',
    subscription_chat: 'id, mission, [mission+id]',
    subscription_feature: 'id, mission, [mission+id]',
    subscription_layer: 'uid, mission, [mission+uid]',
    subscription_contents: 'uid, mission, [mission+uid]',
    subscription_changes: '++id, mission',

    mission_template: 'id, name',
    mission_template_log: 'id, template, [template+id]',
}).upgrade(async (tx) => {
    await tx.table('subscription_feature').toCollection().modify({
        synced: true,
        deleted: false,
        attempts: 0,
    });
});

db.version(5).stores({
    taxonomy: 'type',
});

db.version(6).stores({
    feature_history: 'id, uid, time, [uid+time]',
});

db.version(7).upgrade(async (tx) => {
    const kv = tx.table<DBKV, string>('kv');
    const files = tx.table<DBProfileFile, string>('profile_file');

    for (const file of await files.toArray()) {
        const size = Number((await kv.get(`pmtiles::size::${file.id}`))?.value);

        if (!size) {
            await files.delete(file.id);
            continue;
        }

        const native = !!await kv.get(`pmtiles::native::${file.id}`);

        await files.put({
            ...file,
            offline: { backend: native ? 'native' : 'opfs', state: 'complete', size, started: 0 }
        });
    }

    await kv.where('key').startsWith('pmtiles::').delete();
});

// Chatrooms are keyed by a server assigned ID - everything cached under a peer UID is refetched
db.version(8).stores({
    chatroom: 'id',
    chatroom_chats: 'id, chatroom',
}).upgrade(async (tx) => {
    await tx.table('chatroom').clear();
    await tx.table('chatroom_chats').clear();
});

db.version(9).stores({
    plugin: 'id',
});

let reopenPromise: Promise<void> | null = null;

// An IndexedDB open issued while a page is unloading leaves WKWebView's
// database process holding an orphaned request that deadlocks the next
// page's first IndexedDB operation until the app is fully restarted. Close
// proactively on pagehide and suppress the auto-reopen; a pageshow (bfcache
// restore) resumes.
let shuttingDown = false;

let suspended = false;

if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
        shuttingDown = true;

        try {
            db.close();
        } catch (err) {
            console.warn('Failed to close database on navigation', err);
        }
    });

    window.addEventListener('pageshow', () => {
        if (shuttingDown) {
            shuttingDown = false;
            void ensureDatabase();
        }
    });
}

const VERSION_RELOAD_KEY = 'cloudtak-db-version-reload';
const VERSION_RELOAD_COOLDOWN_MS = 60_000;

/**
 * Another session running a newer build upgraded the schema past what this
 * bundle declares - the connection can never reopen, so reload once to pick
 * up the newer build. The cooldown stops a loop if the old build is still served.
 */
function reloadForNewerSchema(): boolean {
    if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return false;

    try {
        const last = Number(sessionStorage.getItem(VERSION_RELOAD_KEY)) || 0;
        if (Date.now() - last < VERSION_RELOAD_COOLDOWN_MS) return false;
        sessionStorage.setItem(VERSION_RELOAD_KEY, String(Date.now()));
    } catch {
        return false;
    }

    console.warn('IndexedDB schema is newer than this build - reloading to pick up the update');
    shuttingDown = true;
    window.location.reload();
    return true;
}

export async function ensureDatabase(): Promise<void> {
    if (shuttingDown || suspended || db.isOpen()) return;

    if (!reopenPromise) {
        reopenPromise = (async () => {
            let lastError: unknown;
            for (let attempt = 0; attempt < 5; attempt++) {
                if (shuttingDown || suspended || db.isOpen()) return;

                try {
                    await db.open();
                    return;
                } catch (err) {
                    if (db.isOpen()) return;
                    lastError = err;

                    if ((err as { name?: string } | null)?.name === 'VersionError') {
                        if (reloadForNewerSchema()) return;
                        throw err;
                    }
                    console.warn(`Dexie reopen attempt ${attempt + 1} failed:`, err);
                    await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
                }
            }
            throw lastError;
        })().finally(() => {
            reopenPromise = null;
        });
    }

    return reopenPromise;
}

const TRANSIENT_DB_ERROR_NAMES = new Set([
    'AbortError',
    'DatabaseClosedError',
    'PrematureCommitError',
    'TransactionInactiveError',
    'InvalidStateError',
    'UnknownError'
]);

const TRANSIENT_DB_ERROR_MESSAGES = [
    'transaction finished',
    'transaction is not active',
    'transaction was aborted',
    'transaction aborted',
    'objectstore',
    'connection is closing',
    'premature commit'
];

// A close that arrives while suspended (the storage process died) is
// reopened on resume rather than immediately
let closedWhileSuspended = false;

db.on('close', () => {
    if (shuttingDown) return;

    if (suspended) {
        closedWhileSuspended = true;
        return;
    }

    void ensureDatabase();
});

/** Thrown for any IndexedDB access while suspendDatabase() is in effect */
export class DatabaseSuspendedError extends Error {
    constructor(message = 'IndexedDB is suspended while the app is in the background') {
        super(message);
        this.name = 'DatabaseSuspendedError';
    }
}

export class DatabaseUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DatabaseUnavailableError';
    }
}

// Feature ids whose persist was skipped while suspended. Re-persisted from
// the in-memory copy on resume so the offline cache does not drift.
const deferredFeatureIds = new Set<string>();

export function isDatabaseSuspended(): boolean {
    return suspended;
}

// Matched by name - the class does not survive the Comlink boundary
export function isDatabaseSuspendedError(err: unknown): boolean {
    return (err as { name?: string } | null)?.name === 'DatabaseSuspendedError';
}

let liveQueryDropped = false;

/**
 * Dexie liveQuery that survives suspension. Any other rejection ends the
 * subscription for good; Dexie discards an AbortError and keeps listening,
 * and resumeDatabase() re-runs what was skipped.
 */
export function liveQuery<T>(querier: () => T | Promise<T>): Observable<T> {
    return dexieLiveQuery(async () => {
        try {
            return await querier();
        } catch (err) {
            if (!isDatabaseSuspendedError(err)) throw err;
            liveQueryDropped = true;
            throw new DOMException('liveQuery skipped while suspended', 'AbortError');
        }
    });
}

/**
 * Reject every IndexedDB transaction synchronously, before an
 * IDBTransaction is opened, so nothing is ever in flight while the app is
 * backgrounded. A closed database is not reopened until resumeDatabase().
 */
export function suspendDatabase(): void {
    suspended = true;
}

export function resumeDatabase(): void {
    if (!suspended) return;
    suspended = false;

    if (closedWhileSuspended && !shuttingDown) {
        closedWhileSuspended = false;
        void ensureDatabase();
    }

    if (liveQueryDropped) {
        liveQueryDropped = false;
        Dexie.on.storagemutated.fire({ all: new RangeSet(-Infinity, [[]]) });
    }
}

export function deferFeaturePersist(id: string): void {
    deferredFeatureIds.add(id);
}

export function takeDeferredFeatureIds(): string[] {
    const ids = [...deferredFeatureIds];
    deferredFeatureIds.clear();
    return ids;
}

db.use({
    stack: 'dbcore',
    name: 'CloudTAKSuspend',
    create: (core) => ({
        ...core,
        transaction: (stores, mode, options) => {
            if (suspended) throw new DatabaseSuspendedError();
            return core.transaction(stores, mode, options);
        }
    })
});

export function isTransientDbError(err: unknown): boolean {
    const e = err as { name?: string; message?: string } | null;
    if (TRANSIENT_DB_ERROR_NAMES.has(e?.name ?? '')) return true;

    const message = (e?.message ?? '').toLowerCase();
    return TRANSIENT_DB_ERROR_MESSAGES.some((fragment) => message.includes(fragment));
}

export async function withDbRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
    // Never let a retry reopen a closed database while suspended
    if (suspended) throw new DatabaseSuspendedError();

    let lastError: unknown;

    for (let attempt = 0; attempt < attempts; attempt++) {
        try {
            await ensureDatabase();
            return await fn();
        } catch (err) {
            lastError = err;
            if (!isTransientDbError(err)) throw err;

            await ensureDatabase();
            await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
        }
    }

    throw lastError;
}

/**
 * Bounded round trip to the storage process. A wedged IndexedDB (see
 * suspendDatabase()) never answers, so callers on a boot path use this to
 * fail in seconds with a DatabaseUnavailableError instead of hanging until
 * their own, much longer, stage timeout.
 */
export async function probeDatabase(timeoutMs: number): Promise<void> {
    const probe = (async () => {
        await ensureDatabase();
        await db.config.count();
    })();

    try {
        await withTimeout(probe, timeoutMs, 'IndexedDB probe');
    } catch (err) {
        if (err instanceof TimeoutError) {
            throw new DatabaseUnavailableError(`IndexedDB did not respond within ${timeoutMs}ms - the WebView storage process is not answering`);
        }

        throw err;
    }
}
