import Err from '@openaddresses/batch-error';
import Modeler, { GenericList, GenericListInput, GenericIterInput } from '@openaddresses/batch-generic';
import { Static } from '@sinclair/typebox';
import { CoreEventResponse, GeoJSONFeatureGeometryPoint } from '../types.js';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { CoreEntity, CoreEntityEvent, CoreEntityDevice, CoreEntityChannel, CoreEntityExternal } from '../schema.js';
import { LayerMapping_Destination } from '../enums.js';
import type { PgInsertValue, PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { SQL, is, sql, eq, and, asc, desc, getTableColumns, getTableName } from 'drizzle-orm';

/** kind is internal - keep it out of payloads */
export const EntityColumns = Object.fromEntries(
    Object.entries(getTableColumns(CoreEntity)).filter(([name]) => name !== 'kind' && name !== 'stale'),
) as Omit<ReturnType<typeof getTableColumns<typeof CoreEntity>>, 'kind' | 'stale'>;

/** Event side table columns - the shared primary key is already selected from core_entity */
const EventColumns = Object.fromEntries(
    Object.entries(getTableColumns(CoreEntityEvent)).filter(([name]) => name !== 'id'),
) as Omit<ReturnType<typeof getTableColumns<typeof CoreEntityEvent>>, 'id'>;

const EVENT_KEYS = new Set(Object.keys(EventColumns));

/** Device side table columns - the shared primary key is already selected from core_entity */
export const DeviceColumns = Object.fromEntries(
    Object.entries(getTableColumns(CoreEntityDevice)).filter(([name]) => name !== 'id'),
) as Omit<ReturnType<typeof getTableColumns<typeof CoreEntityDevice>>, 'id'>;

export type WithSQL<T> = { [K in keyof T]: T[K] | SQL };

export type CoreEntityEventInsert = WithSQL<Omit<typeof CoreEntity.$inferInsert, 'kind'> & Omit<typeof CoreEntityEvent.$inferInsert, 'id'>>;
export type CoreEntityEventUpdate = Partial<WithSQL<Omit<typeof CoreEntity.$inferInsert, 'id' | 'kind'> & Omit<typeof CoreEntityEvent.$inferInsert, 'id'>>>;

/** Database or transaction the Entity writers run against */
export type Writer = Pick<PostgresJsDatabase<Record<string, unknown>>, 'insert' | 'update' | 'delete'>;

/** Transaction the Entity UPSERTs run inside */
export type Transaction = Writer & Pick<PostgresJsDatabase<Record<string, unknown>>, 'select' | 'execute' | '$count'>;

type Side = typeof CoreEntityEvent | typeof CoreEntityDevice;

/** Who a list of Entities is scoped to - a Connection, a user and their active Channels, or null for every Entity */
export type EntityScope = { connection: number } | { username: string; channels: number[] } | null;

/** Channels of every Entity as a JSON array - left join against core_entity.id */
export function channelsSubquery(pool: Pick<PostgresJsDatabase<Record<string, unknown>>, 'select'>) {
    return pool
        .select({
            entity: CoreEntityChannel.entity,
            channels: sql`JSON_AGG(core_entity_channel.channel::BIGINT ORDER BY core_entity_channel.channel::BIGINT)`.as('channels'),
        })
        .from(CoreEntityChannel)
        .groupBy(CoreEntityChannel.entity)
        .as('channels');
}

/** core_entity WHERE fragment matching Entities shared with any of the given Channels */
export function sharedWith(channels: number[]): SQL {
    if (!channels.length) return sql`False`;

    return sql`EXISTS (
        SELECT 1
        FROM core_entity_channel
        WHERE core_entity_channel.entity = core_entity.id
        AND core_entity_channel.channel IN ${channels}
    )`;
}

/** core_entity WHERE fragment of a name filtered list of Entities within a scope - channel narrows it to Entities shared with any of the given Channels */
export function scopedWhere(filter: string, scope: EntityScope, channel: number[]): SQL {
    const shared = channel.length === 0 ? sql`True` : sharedWith(channel);

    if (scope === null) {
        return sql`
            name ~* ${filter}
            AND ${shared}
        `;
    } else if ('connection' in scope) {
        return sql`
            name ~* ${filter}
            AND connection = ${scope.connection}
            AND ${shared}
        `;
    } else {
        return sql`
            name ~* ${filter}
            AND (username = ${scope.username} OR ${sharedWith(scope.channels)})
            AND ${shared}
        `;
    }
}

/** core_entity object column merged with the given properties */
export function mergeObject(column: string, properties: Record<string, unknown>): SQL {
    return sql`${sql.identifier(getTableName(CoreEntity))}.${sql.identifier(column)} || ${JSON.stringify(properties)}::text::jsonb`;
}

/** System a submitted record's external ID is filed under when its Map names none */
export const DEFAULT_EXTERNAL_SYSTEM = 'default';

export type ExternalId = { system: string; value: string };

/** External IDs of every Entity as a JSON object keyed by system - correlated against core_entity.id */
export const EXTERNAL_IDS = sql`COALESCE((
    SELECT JSON_OBJECT_AGG(core_entity_external.system, core_entity_external.value ORDER BY core_entity_external.system)
    FROM core_entity_external
    WHERE core_entity_external.entity = core_entity.id
), '{}'::JSON)`;

/**
 * Set the ID of an Entity in a single external system - an empty value removes
 * the system. connection & kind are copied onto the row for the uniqueness of
 * a value per system within the Connection & kind
 */
export async function setExternalId(
    tx: Writer,
    entity: { id: string; kind: LayerMapping_Destination; connection: number | null },
    external: ExternalId,
): Promise<void> {
    if (!external.value) {
        await tx.delete(CoreEntityExternal).where(and(eq(CoreEntityExternal.entity, entity.id), eq(CoreEntityExternal.system, external.system)));
        return;
    }

    await tx.insert(CoreEntityExternal)
        .values({ entity: entity.id, connection: entity.connection, kind: entity.kind, system: external.system, value: external.value })
        .onConflictDoUpdate({
            target: [CoreEntityExternal.entity, CoreEntityExternal.system],
            set: { value: external.value },
        });
}

/** Replace the Channels an Entity is shared with */
export async function setChannels(tx: Writer, id: string, channels: number[]): Promise<void> {
    await tx.delete(CoreEntityChannel).where(eq(CoreEntityChannel.entity, id));

    if (channels.length) {
        await tx.insert(CoreEntityChannel).values(channels.map(channel => ({ entity: id, channel: BigInt(channel) })));
    }
}

/** Split a flat set of values into the core_entity half & the side table half - side names the side table's columns */
export function splitEntity(values: Record<string, unknown>, side: Set<string>): { entity: Record<string, unknown>; side: Record<string, unknown> } {
    const split = { entity: {} as Record<string, unknown>, side: {} as Record<string, unknown> };

    for (const [key, value] of Object.entries(values)) {
        if (value === undefined) continue;
        (side.has(key) ? split.side : split.entity)[key] = value;
    }

    return split;
}

export function splitEvent(values: Record<string, unknown>): { entity: Record<string, unknown>; event: Record<string, unknown> } {
    const { entity, side } = splitEntity(values, EVENT_KEYS);
    return { entity, event: side };
}

/**
 * Every Board of every Channel the Event is shared with, each carrying the
 * Column the Event currently sits in on that Board (null when the Event has
 * not been nominated to it) and the Board's Columns for rendering
 *
 * Correlated against `core_entity` so it can be selected alongside either a
 * single Event or a page of them
 */
const BOARDS = sql`COALESCE((
    SELECT JSON_AGG(brd ORDER BY brd.channel, brd.name)
    FROM (
        SELECT
            core_entity_board.id AS id,
            core_entity_board.name AS name,
            core_entity_board.channel::INT AS channel,
            placement."column" AS "column",
            COALESCE((
                SELECT JSON_AGG(col ORDER BY col.position, col.name)
                FROM (
                    SELECT
                        core_entity_board_column.id AS id,
                        core_entity_board_column.name AS name,
                        core_entity_board_column.color AS color,
                        core_entity_board_column.type AS type,
                        core_entity_board_column.position AS position
                    FROM core_entity_board_column
                    WHERE core_entity_board_column.board = core_entity_board.id
                ) col
            ), '[]'::JSON) AS columns
        FROM core_entity_board
        LEFT JOIN core_entity_board_event AS placement
            ON placement.board = core_entity_board.id
            AND placement.event = core_entity.id
        WHERE core_entity_board.channel IN (
            SELECT core_entity_channel.channel
            FROM core_entity_channel
            WHERE core_entity_channel.entity = core_entity.id
        )
    ) brd
), '[]'::JSON)`;

/** An Event is active until its ended time - a future ended keeps it active until then */
export const ACTIVE = sql<boolean>`(${CoreEntityEvent.ended} IS NULL OR ${CoreEntityEvent.ended} > Now())`;

/** Ending an Event now never moves an end time that has already passed */
export const END_NOW = sql`LEAST(COALESCE(${CoreEntityEvent.ended}, Now()), Now())`;

/** Seconds until an Entity stops being broadcast - NULL for an Entity that never expires */
export const REMAINING = sql<number | null>`EXTRACT(EPOCH FROM (${CoreEntity.updated} + ${CoreEntity.stale} * INTERVAL '1 second' - Now()))::FLOAT8`;

/** An Entity is live until its stale seconds have passed since its last update */
export const LIVE = sql<boolean>`(${CoreEntity.stale} IS NULL OR ${CoreEntity.updated} + ${CoreEntity.stale} * INTERVAL '1 second' > Now())`;

/** An Entity is broadcast as CoT when it is located & live - a Device, or an Event that is still active */
export const BROADCAST = sql<boolean>`(${CoreEntity.geometry} IS NOT NULL AND ${LIVE} AND (${CoreEntity.kind} = ${LayerMapping_Destination.COREDEVICE} OR ${ACTIVE}))`;

type BroadcastEntity = Omit<typeof CoreEntity.$inferSelect, 'kind' | 'geometry' | 'stale'> & {
    remaining: number | null;
    geometry: Static<typeof GeoJSONFeatureGeometryPoint>;
    channels: number[];
    external_ids: Record<string, string>;
};

/** A located Entity with the columns of its kind's side table - `kind` says which */
export type CoreEntityBroadcast
    = (BroadcastEntity & { kind: LayerMapping_Destination.COREEVENT } & Omit<typeof CoreEntityEvent.$inferSelect, 'id'>)
        | (BroadcastEntity & { kind: LayerMapping_Destination.COREDEVICE } & Omit<typeof CoreEntityDevice.$inferSelect, 'id'>);

export default class CoreEntityModel extends Modeler<typeof CoreEntity> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, CoreEntity);
    }

    /** Create an Event across core_entity & core_entity_event - returns the new id */
    async generateEvent(values: CoreEntityEventInsert, tx: Writer = this.pool): Promise<string> {
        const { entity, event } = splitEvent(values);

        const [row] = await tx.insert(CoreEntity)
            .values({ ...entity, kind: LayerMapping_Destination.COREEVENT } as PgInsertValue<typeof CoreEntity>)
            .returning({ id: CoreEntity.id });

        await tx.insert(CoreEntityEvent).values({ ...event, id: row.id });

        return row.id;
    }

    /** Update an Event across core_entity & core_entity_event - core_entity.updated is always touched */
    async commitEvent(id: string, values: CoreEntityEventUpdate, tx: Writer = this.pool): Promise<void> {
        const { entity, event } = splitEvent(values);

        const updated = await tx.update(CoreEntity)
            .set({ ...entity, updated: sql`Now()` })
            .where(eq(CoreEntity.id, id))
            .returning({ id: CoreEntity.id });

        if (!updated.length) throw new Err(404, null, 'Item Not Found');

        if (Object.keys(event).length) {
            await tx.update(CoreEntityEvent)
                .set(event)
                .where(eq(CoreEntityEvent.id, id));
        }
    }

    /** Create an Event with its Channels & external ID in a single transaction - returns the new id */
    async createEvent(values: CoreEntityEventInsert & { connection: number | null }, channels: number[], external?: ExternalId): Promise<string> {
        return await this.pool.transaction(async (tx) => {
            const id = await this.generateEvent(values, tx);

            await setChannels(tx, id, channels);

            if (external !== undefined) await setExternalId(tx, { id, kind: LayerMapping_Destination.COREEVENT, connection: values.connection }, external);

            return id;
        });
    }

    /** Update an Event and its external ID in a single transaction */
    async updateEvent(event: { id: string; connection: number | null }, values: CoreEntityEventUpdate, external?: ExternalId): Promise<void> {
        await this.pool.transaction(async (tx) => {
            await this.commitEvent(event.id, values, tx);

            if (external !== undefined) await setExternalId(tx, { id: event.id, kind: LayerMapping_Destination.COREEVENT, connection: event.connection }, external);
        });
    }

    /** @returns the ids of Events that ended before the cutoff - an open ended Event never matches */
    async endedBefore(cutoff: string): Promise<string[]> {
        const pgres = await this.pool
            .select({ id: CoreEntityEvent.id })
            .from(CoreEntityEvent)
            .where(sql`${CoreEntityEvent.ended} < ${cutoff}::timestamptz`);

        return pgres.map(row => row.id);
    }

    /** Replace the Channels an Entity is shared with */
    async setChannels(id: string, channels: number[], tx: Writer = this.pool): Promise<void> {
        await setChannels(tx, id, channels);
    }

    /** Share an Entity with further Channels */
    async addChannels(id: string, channels: number[], tx: Writer = this.pool): Promise<void> {
        await tx.insert(CoreEntityChannel).values(channels.map(channel => ({ entity: id, channel: BigInt(channel) })));
    }

    /** Number of Channels an Entity is shared with */
    async countChannels(id: string, tx: Pick<Transaction, '$count'> = this.pool): Promise<number> {
        return await tx.$count(CoreEntityChannel, eq(CoreEntityChannel.entity, id));
    }

    /**
     * UPSERT the core_entity half of a record on its external ID within the
     * Connection & kind - an advisory lock serialises concurrent submissions of
     * the same ID so exactly one of them inserts
     */
    async upsertByExternal(
        kind: LayerMapping_Destination,
        connection: number,
        external: ExternalId | null,
        values: Record<string, unknown>,
        set: Record<string, unknown>,
        tx: Transaction,
    ): Promise<{ id: string; inserted: boolean }> {
        if (external) {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${connection}:${kind}:${external.system}:${external.value}`}::text))`);

            const [existing] = await tx.select({ id: CoreEntityExternal.entity })
                .from(CoreEntityExternal)
                .where(and(
                    eq(CoreEntityExternal.connection, connection),
                    eq(CoreEntityExternal.kind, kind),
                    eq(CoreEntityExternal.system, external.system),
                    eq(CoreEntityExternal.value, external.value),
                ));

            if (existing) {
                await tx.update(CoreEntity)
                    .set(set as PgUpdateSetSource<typeof CoreEntity>)
                    .where(eq(CoreEntity.id, existing.id));

                return { id: existing.id, inserted: false };
            }
        }

        const [row] = await tx.insert(CoreEntity)
            .values({ ...values, kind } as PgInsertValue<typeof CoreEntity>)
            .returning({ id: CoreEntity.id });

        if (external) await setExternalId(tx, { id: row.id, kind, connection }, external);

        return { id: row.id, inserted: true };
    }

    /** UPSERT the side table half of a record of the given kind on the shared primary key */
    async upsertSide(kind: LayerMapping_Destination, id: string, values: Record<string, unknown>, set: Record<string, unknown>, tx: Writer): Promise<void> {
        if (kind === LayerMapping_Destination.COREDEVICE) {
            await this.#side(CoreEntityDevice, id, values, set, tx);
        } else {
            await this.#side(CoreEntityEvent, id, values, set, tx);
        }
    }

    async #side<T extends Side>(table: T, id: string, values: Record<string, unknown>, set: Record<string, unknown>, tx: Writer): Promise<void> {
        const insert = tx.insert(table).values({ ...values, id } as PgInsertValue<T>);

        if (Object.keys(set).length) {
            await insert.onConflictDoUpdate({ target: table.id, set: set as PgUpdateSetSource<T> });
        } else {
            await insert.onConflictDoNothing({ target: table.id });
        }
    }

    /** The kind and sharing columns of an Entity of any kind - enough for access control */
    async shared_from(id: string): Promise<{
        id: string;
        kind: LayerMapping_Destination;
        username: string | null;
        connection: number | null;
        editable: boolean;
        channels: number[];
    }> {
        const SubTable = channelsSubquery(this.pool);

        const pgres = await this.pool
            .select({
                id: CoreEntity.id,
                kind: CoreEntity.kind,
                username: CoreEntity.username,
                connection: CoreEntity.connection,
                editable: CoreEntity.editable,
                channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
            })
            .from(CoreEntity)
            .leftJoin(SubTable, eq(CoreEntity.id, SubTable.entity))
            .where(eq(CoreEntity.id, id))
            .limit(1);

        if (pgres.length !== 1) throw new Err(404, null, `Item Not Found`);

        return { ...pgres[0], channels: pgres[0].channels as number[] };
    }

    async augmented_from(id: unknown): Promise<Static<typeof CoreEventResponse>> {
        const SubTable = channelsSubquery(this.pool);

        const pgres = await this.pool
            .select({
                event: { ...EntityColumns, ...EventColumns },
                active: ACTIVE.as('active'),
                external_ids: EXTERNAL_IDS.as('external_ids'),
                channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
                boards: BOARDS.as('boards'),
            })
            .from(CoreEntity)
            .innerJoin(CoreEntityEvent, eq(CoreEntity.id, CoreEntityEvent.id))
            .leftJoin(SubTable, eq(CoreEntity.id, SubTable.entity))
            .where(is(id, SQL) ? id as SQL<unknown> : eq(this.requiredPrimaryKey(), id))
            .limit(1);

        if (pgres.length !== 1) throw new Err(404, null, `Item Not Found`);

        return {
            ...pgres[0].event,
            active: pgres[0].active,
            external_ids: pgres[0].external_ids as Record<string, string>,
            geometry: pgres[0].event.geometry as Static<typeof GeoJSONFeatureGeometryPoint>,
            channels: pgres[0].channels as number[],
            boards: pgres[0].boards as Static<typeof CoreEventResponse>['boards'],
        };
    }

    /** Iterating variant of augmented_list */
    async* augmented_iter(query: GenericIterInput & { boards?: boolean } = {}): AsyncGenerator<Static<typeof CoreEventResponse>> {
        const pagesize = query.pagesize || 100;
        let page = 0;
        let pgres;

        do {
            pgres = await this.augmented_list({
                page,
                limit: pagesize,
                order: query.order,
                where: query.where,
                boards: query.boards,
            });

            for (const row of pgres.items) {
                yield row;
            }

            page++;
        } while (pgres.items.length === pagesize);
    }

    /**
     * `boards` is a correlated subquery run once per returned row - callers
     * that never surface it (ie the Event => CoT broadcast loop) opt out
     */
    async augmented_list(query: GenericListInput & { boards?: boolean } = {}): Promise<GenericList<Static<typeof CoreEventResponse>>> {
        const order = query.order && query.order === 'desc' ? desc : asc;
        const orderBy = order(query.sort ? this.key(query.sort) : this.requiredPrimaryKey());

        const SubTable = channelsSubquery(this.pool);

        const pgres = await this.pool
            .select({
                count: sql<string>`count(*) OVER()`.as('count'),
                event: { ...EntityColumns, ...EventColumns },
                active: ACTIVE.as('active'),
                external_ids: EXTERNAL_IDS.as('external_ids'),
                channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
                boards: (query.boards === false ? sql`'[]'::JSON` : BOARDS).as('boards'),
            })
            .from(CoreEntity)
            .innerJoin(CoreEntityEvent, eq(CoreEntity.id, CoreEntityEvent.id))
            .leftJoin(SubTable, eq(CoreEntity.id, SubTable.entity))
            .where(query.where)
            .orderBy(orderBy)
            .limit(query.limit || 10)
            .offset((query.page || 0) * (query.limit || 10));

        if (pgres.length === 0) {
            return { total: 0, items: [] };
        } else {
            return {
                total: parseInt(pgres[0].count),
                items: pgres.map((t) => {
                    return {
                        ...t.event,
                        active: t.active,
                        external_ids: t.external_ids as Record<string, string>,
                        geometry: t.event.geometry as Static<typeof GeoJSONFeatureGeometryPoint>,
                        channels: t.channels as number[],
                        boards: t.boards as Static<typeof CoreEventResponse>['boards'],
                    };
                }),
            };
        }
    }

    /**
     * Stream every Entity to broadcast as CoT regardless of kind - both side
     * tables are joined and the row's kind picks which one populated it
     */
    async* broadcast_iter(opts: { id?: string; pagesize?: number } = {}): AsyncGenerator<CoreEntityBroadcast> {
        const pagesize = opts.pagesize || 100;
        const SubTable = channelsSubquery(this.pool);
        const where = opts.id ? and(BROADCAST, eq(CoreEntity.id, opts.id)) : BROADCAST;

        let page = 0;
        let pgres;

        do {
            pgres = await this.pool
                .select({
                    entity: { ...EntityColumns, kind: CoreEntity.kind },
                    event: EventColumns,
                    device: DeviceColumns,
                    remaining: REMAINING.as('remaining'),
                    external_ids: EXTERNAL_IDS.as('external_ids'),
                    channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
                })
                .from(CoreEntity)
                .leftJoin(CoreEntityEvent, eq(CoreEntity.id, CoreEntityEvent.id))
                .leftJoin(CoreEntityDevice, eq(CoreEntity.id, CoreEntityDevice.id))
                .leftJoin(SubTable, eq(CoreEntity.id, SubTable.entity))
                .where(where)
                .orderBy(asc(CoreEntity.id))
                .limit(pagesize)
                .offset(page * pagesize);

            for (const row of pgres) {
                const { kind, ...entity } = row.entity;

                const base = {
                    ...entity,
                    remaining: row.remaining,
                    geometry: entity.geometry as Static<typeof GeoJSONFeatureGeometryPoint>,
                    channels: row.channels as number[],
                    external_ids: row.external_ids as Record<string, string>,
                };

                if (kind === LayerMapping_Destination.COREDEVICE && row.device) {
                    yield { ...base, ...row.device, kind: LayerMapping_Destination.COREDEVICE };
                } else if (kind === LayerMapping_Destination.COREEVENT && row.event) {
                    yield { ...base, ...row.event, kind: LayerMapping_Destination.COREEVENT };
                }
            }

            page++;
        } while (pgres.length === pagesize);
    }
}
