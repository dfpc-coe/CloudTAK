import { randomUUID, createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Static } from '@sinclair/typebox';
import type SQS from '@aws-sdk/client-sqs';
import type CoT from '@tak-ps/node-cot';
import { CoTParser } from '@tak-ps/node-cot';
import { OutgoingMessageType, OutgoingAction, StaticCapabilities } from '@tak-ps/etl';
import type Config from './config.js';
import type ConnectionConfig from './connection-config.js';
import type {
    CoreEventResponse,
    CoreEventBoardResponse,
    CoreEventBoardColumnResponse,
    CoreEventBoardEventResponse,
} from './types.js';
import Filter from './filter.js';
import type { FilterContainer } from './filter.js';
import Queue from './aws/queue.js';
import { connectionChannels } from './control/tak-channels.js';
import ConnectionControl from './control/connection.js';

export { OutgoingAction as ETLEventAction };

type Message = {
    group: string;
    body: Record<string, unknown>;
};

const SQS_GROUP_ID = /^[A-Za-z0-9!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]{1,128}$/;

type FeatureListener = {
    layer: number;
    filters: Static<typeof FilterContainer>;
};

/**
 * Delivery of Outgoing ETL Events - the SQS messages a Layer's Outgoing Task
 * is invoked with, in the `OutgoingMessage` envelope of @tak-ps/etl
 *
 * Feature events are the streaming CoTs of a Connection, delivered to every
 * enabled Outgoing Layer of that Connection subscribed to `feature:*`. The
 * listeners of a Connection are cached per process and dropped via
 * `featureRefresh` whenever the API changes a Layer's outgoing config, so the
 * per-CoT path never touches the database. Every other type is a lifecycle
 * change of a Channel scoped resource, delivered to Outgoing Layers subscribed
 * to `<type>:<action>` whose Connection has one of the resource's Channels
 * active
 */
export default class ETLEvents {
    config: Config;
    queue: Queue;
    listeners: Map<number, Promise<FeatureListener[]>>;

    constructor(config: Config) {
        this.config = config;
        this.queue = new Queue();
        this.listeners = new Map();
    }

    async queueUrl(layer: number): Promise<string> {
        const arnPrefix = (await this.config.fetchArnPrefix()).split(':');
        return `https://sqs.${arnPrefix[3]}.amazonaws.com/${arnPrefix[4]}/${this.config.StackName}-layer-${layer}-outgoing.fifo`;
    }

    /** Drop the cached feature listeners of a Connection so the next batch reloads them */
    featureRefresh(connection: number): void {
        this.listeners.delete(connection);
    }

    async featureListeners(connection: number): Promise<FeatureListener[]> {
        let listeners = this.listeners.get(connection);

        if (!listeners) {
            listeners = this.loadFeatureListeners(connection);
            this.listeners.set(connection, listeners);
            listeners.catch(() => this.listeners.delete(connection));
        }

        return await listeners;
    }

    async loadFeatureListeners(connection: number): Promise<FeatureListener[]> {
        const resource = `${OutgoingMessageType.Feature}:*`;
        const listeners: FeatureListener[] = [];

        for await (const layer of this.config.models.Layer.augmented_iter({
            where: sql`
                layers.connection = ${connection}
                AND layers.enabled IS True
                AND layers_outgoing.layer IS NOT NULL
                AND layers_outgoing.subscriptions && ARRAY[${resource}]::TEXT[]
            `,
        })) {
            if (!layer.outgoing) continue;
            if (!StaticCapabilities.isSubscribedOutgoingType(layer.outgoing.subscriptions, resource)) continue;

            listeners.push({ layer: layer.id, filters: layer.outgoing.filters });
        }

        return listeners;
    }

    async features(conn: ConnectionConfig, cots: CoT[]): Promise<boolean> {
        if (this.config.noetlevents || cots.length === 0) return true;

        // Only Machine Connections (numeric ids) can own Outgoing Layers
        if (typeof conn.id !== 'number') return true;

        for (const listener of await this.featureListeners(conn.id)) {
            const messages: Message[] = [];
            for (const cot of cots) {
                if (await Filter.test(listener.filters, cot)) continue;

                messages.push({
                    group: `${listener.layer}-${cot.uid()}`,
                    body: {
                        type: OutgoingMessageType.Feature,
                        xml: CoTParser.to_xml(cot),
                        geojson: await CoTParser.to_geojson(cot, { extensions: true }),
                    },
                });
            }

            await this.submit(listener.layer, messages);
        }

        return true;
    }

    /** `event:<action>` - a CoreEntity, scoped to the Channels it is shared with */
    async event(action: OutgoingAction, event: Static<typeof CoreEventResponse>): Promise<void> {
        await this.deliver(OutgoingMessageType.Event, action, event.id, event.channels.map(Number), event);
    }

    /** `board:<action>` - a CoreEntity Board, scoped to its Channel */
    async board(action: OutgoingAction, board: Static<typeof CoreEventBoardResponse>): Promise<void> {
        await this.deliver(OutgoingMessageType.Board, action, board.id, [board.channel], board);
    }

    /** `board:column:<action>` - a Column, scoped to the Channel of the Board it belongs to */
    async boardColumn(action: OutgoingAction, channel: number, column: Static<typeof CoreEventBoardColumnResponse>): Promise<void> {
        await this.deliver(OutgoingMessageType.BoardColumn, action, column.id, [channel], column);
    }

    /** `board:event:<action>` - a CoreEntity placed on a Board, scoped to the Channel of that Board */
    async boardEvent(action: OutgoingAction, channel: number, placement: Static<typeof CoreEventBoardEventResponse>): Promise<void> {
        await this.deliver(OutgoingMessageType.BoardEvent, action, placement.id, [channel], placement);
    }

    /**
     * Deliver a `<type>:<action>` message to every enabled Outgoing Layer
     * subscribed to it (or to `<type>:*`) whose Connection has one of the
     * given Channels active
     */
    async deliver(
        type: OutgoingMessageType,
        action: OutgoingAction,
        id: string,
        shared: number[],
        data: Record<string, unknown>,
    ): Promise<void> {
        if (this.config.noetlevents) return;

        const resource = `${type}:${action}`;
        const channels = new Set(shared);
        if (!channels.size) return;

        const overlaps = new Map<number, number[]>();

        for await (const layer of this.config.models.Layer.augmented_iter({
            where: sql`
                layers.enabled IS True
                AND layers.connection IS NOT NULL
                AND layers_outgoing.layer IS NOT NULL
                AND layers_outgoing.subscriptions && ARRAY[${resource}, ${`${type}:*`}]::TEXT[]
            `,
        })) {
            if (!layer.outgoing || layer.connection === null) continue;
            if (!StaticCapabilities.isSubscribedOutgoingType(layer.outgoing.subscriptions, resource)) continue;

            let overlap = overlaps.get(layer.connection);
            if (!overlap) {
                let active = new Set<number>();
                try {
                    active = await this.connectionChannels(layer.connection);
                } catch (err) {
                    console.error(`ETLEvents: failed to resolve Channels of Connection ${layer.connection}:`, err);
                }

                overlap = [...channels].filter(channel => active.has(channel)).sort((a, b) => a - b);
                overlaps.set(layer.connection, overlap);
            }

            if (!overlap.length) continue;

            await this.submit(layer.id, [{
                group: `${layer.id}-${id}`,
                body: {
                    type,
                    action,
                    channels: overlap,
                    data,
                },
            }]);
        }
    }

    /**
     * Active Channel bitpos set of a Connection, as seen by the Connection's
     * own certificate
     */
    async connectionChannels(connection: number): Promise<Set<number>> {
        const conn = await ConnectionControl.fromUnchecked(this.config, connection);

        return await connectionChannels(this.config, conn);
    }

    /**
     * SQS only accepts a MessageGroupId of up to 128 alphanumeric & punctuation
     * characters - any other group is replaced by its SHA-256 digest
     */
    static groupId(group: string): string {
        if (SQS_GROUP_ID.test(group)) return group;

        return createHash('sha256').update(group).digest('hex');
    }

    async submit(layer: number, messages: Message[]): Promise<void> {
        if (!messages.length) return;

        const queue = await this.queueUrl(layer);

        for (let i = 0; i < messages.length; i += 10) {
            const entries: SQS.SendMessageBatchRequestEntry[] = messages.slice(i, i + 10).map(message => ({
                Id: randomUUID(),
                MessageGroupId: ETLEvents.groupId(message.group),
                MessageBody: JSON.stringify(message.body),
            }));

            try {
                const res = await this.queue.submit(entries, queue);

                for (const failed of res.Failed || []) {
                    const entry = entries.find(e => e.Id === failed.Id);
                    console.error(`ETLEvents: `, queue, ': message rejected:', failed.Code, failed.Message, entry ? `(group ${entry.MessageGroupId})` : '');
                }
            } catch (err) {
                console.error(`ETLEvents: `, queue, ':', err);
            }
        }
    }
}
