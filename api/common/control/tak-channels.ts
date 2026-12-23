import Err from '@openaddresses/batch-error';
import { TAKAPI } from '@tak-ps/node-tak';
import type Config from '../config.js';
import type { HubClient } from '../hub/index.js';
import { ChannelDirection } from '../enums.js';
import TAKServerControl from './takserver.js';

// Resolvable from either config class; the base Config carries no hub
type ChannelConfig = Config & { hub?: HubClient };

/** A channel the holder of a certificate is a member of, active or not */
export type Channel = {
    bitpos: number;
    name: string;
    active: boolean;
    direction: ChannelDirection;
};

/**
 * Collapse a TAK Server group list into one Channel per bitpos. The TAK Server
 * returns a group once per direction - OUT is delivered to the member (read),
 * IN is accepted from the member (write)
 */
export function toChannels(groups: Array<{ bitpos: number; name: string; direction: string; active: boolean }>): Channel[] {
    const merged = new Map<number, { name: string; active: boolean; read: boolean; write: boolean }>();

    for (const group of groups) {
        const channel = merged.get(group.bitpos) || { name: group.name, active: false, read: false, write: false };

        if (group.direction === ChannelDirection.OUT) channel.read = true;
        else if (group.direction === ChannelDirection.IN) channel.write = true;
        else continue;

        if (group.active) channel.active = true;

        merged.set(group.bitpos, channel);
    }

    return [...merged].map(([bitpos, channel]) => ({
        bitpos,
        name: channel.name,
        active: channel.active,
        direction: channel.read && channel.write
            ? ChannelDirection.BOTH
            : channel.read ? ChannelDirection.OUT : ChannelDirection.IN,
    }));
}

/** Bitpos set of the active channels the member receives from */
export function readable(channels: Channel[]): Set<number> {
    return new Set(channels
        .filter(channel => channel.active && channel.direction !== ChannelDirection.IN)
        .map(channel => channel.bitpos));
}

/**
 * Bitpos set of the channels the member can send to - `active` narrows it to
 * the ones currently active
 */
export function writable(channels: Channel[], opts: { active?: boolean } = {}): Set<number> {
    return new Set(channels
        .filter(channel => channel.direction !== ChannelDirection.OUT && (!opts.active || channel.active))
        .map(channel => channel.bitpos));
}

/**
 * Resolve every channel of a TAK API client.
 *
 * `useCache: true` defers caching to the TAK Server, which serves the user's
 * cached group selection - a client-side cache here would go stale across
 * horizontally scaled API instances when channel selections change
 */
export async function apiChannels(api: TAKAPI): Promise<Channel[]> {
    return toChannels((await api.Group.list({ useCache: true })).data);
}

/**
 * Channels cached on the hub's pooled connection, or null when the
 * connection is not pooled (or the hub is unreachable) and the caller must
 * ask the TAK Server directly
 */
async function hubChannels(config: ChannelConfig, id: number | string): Promise<Channel[] | null> {
    if (!config.hub) return null;

    try {
        return await config.hub.connectionChannels(id);
    } catch (err) {
        console.error(`not ok - hub channel lookup failed for ${id}, falling back to TAK Server:`, err instanceof Error ? err.message : err);
        return null;
    }
}

/**
 * Every channel of a user by email - from the hub while the user holds a
 * pooled connection, otherwise through the user's own certificate so the TAK
 * Server applies their channel selection rather than the Admin cert's
 */
export async function userChannelList(config: ChannelConfig, email: string): Promise<Channel[]> {
    const cached = await hubChannels(config, email);
    if (cached) return cached;

    return await apiChannels(await new TAKServerControl(config).asUser(email));
}

/**
 * Every channel of a Connection - from the hub while the Connection is
 * pooled, otherwise through its own certificate
 */
export async function connectionChannelList(config: ChannelConfig, connection: { id: number; auth: { cert: string; key: string } }): Promise<Channel[]> {
    const cached = await hubChannels(config, connection.id);
    if (cached) return cached;

    return await apiChannels(await new TAKServerControl(config).asConnection(connection));
}

/** Bitpos set of the active channels a user receives from */
export async function userChannels(config: ChannelConfig, email: string): Promise<Set<number>> {
    return readable(await userChannelList(config, email));
}

/** Bitpos set of the active channels a Connection receives from */
export async function connectionChannels(config: ChannelConfig, connection: { id: number; auth: { cert: string; key: string } }): Promise<Set<number>> {
    return readable(await connectionChannelList(config, connection));
}

/** Bitpos set of the channels a user can send to, active or not unless `active` is set */
export async function userWriteChannels(config: ChannelConfig, email: string, opts: { active?: boolean } = {}): Promise<Set<number>> {
    return writable(await userChannelList(config, email), opts);
}

/** Bitpos set of the channels a Connection can send to, active or not unless `active` is set */
export async function connectionWriteChannels(config: ChannelConfig, connection: { id: number; auth: { cert: string; key: string } }, opts: { active?: boolean } = {}): Promise<Set<number>> {
    return writable(await connectionChannelList(config, connection), opts);
}

/**
 * Reject channels outside of the writable set - a channel that does not exist
 * on the TAK Server is one nobody can send to
 */
export function ensureWriteChannels(allowed: Set<number>, channels: number[], who: string): void {
    const invalid = channels.filter(channel => !allowed.has(channel));

    if (invalid.length) {
        throw new Err(400, null, `channels contains Channels that do not exist or that ${who} not able to send to: ${invalid.join(', ')}`);
    }
}

/**
 * Reject channel names outside of the ones that can be sent to - the TAK
 * Server APIs for Missions, Data Packages and Video address channels by name
 */
export function ensureWriteChannelNames(channels: Channel[], names: string[], who: string): void {
    const allowed = writableNames(channels);

    const invalid = names.filter(name => !allowed.has(name));

    if (invalid.length) {
        throw new Err(400, null, `channels contains Channels that do not exist or that ${who} not able to send to: ${invalid.join(', ')}`);
    }
}

/** Names of the channels the member receives from, active or not */
export function readableNames(channels: Channel[]): Set<string> {
    return new Set(channels
        .filter(channel => channel.direction !== ChannelDirection.IN)
        .map(channel => channel.name));
}

/** Names of the channels the member can send to, active or not */
export function writableNames(channels: Channel[]): Set<string> {
    return new Set(channels
        .filter(channel => channel.direction !== ChannelDirection.OUT)
        .map(channel => channel.name));
}
