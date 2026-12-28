import Err from '@openaddresses/batch-error';
import Modeler, { GenericList, GenericListInput } from '@openaddresses/batch-generic';
import { Static } from '@sinclair/typebox';
import { CoreFormResponseResponse } from '../types.js';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { CoreFormResponse, CoreEventResponse } from '../schema.js';
import { SQL, is, sql, eq, and, inArray, asc, desc } from 'drizzle-orm';

export default class CoreFormResponseModel extends Modeler<typeof CoreFormResponse> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, CoreFormResponse);
    }

    async augmented_from(id: unknown): Promise<Static<typeof CoreFormResponseResponse>> {
        const SubTable = this.pool
            .select({
                response: CoreEventResponse.response,
                events: sql`JSON_AGG(core_entity_response.event ORDER BY core_entity_response.event)`.as('events'),
            })
            .from(CoreEventResponse)
            .groupBy(CoreEventResponse.response)
            .as('events');

        const pgres = await this.pool
            .select({
                item: CoreFormResponse,
                events: sql`COALESCE(${SubTable.events}, '[]'::JSON)`.as('events'),
            })
            .from(CoreFormResponse)
            .leftJoin(SubTable, eq(CoreFormResponse.id, SubTable.response))
            .where(is(id, SQL) ? id as SQL<unknown> : eq(this.requiredPrimaryKey(), id))
            .limit(1);

        if (pgres.length !== 1) throw new Err(404, null, `Item Not Found`);

        return {
            ...pgres[0].item,
            events: pgres[0].events as string[],
        };
    }

    async augmented_list(query: GenericListInput = {}): Promise<GenericList<Static<typeof CoreFormResponseResponse>>> {
        const order = query.order && query.order === 'desc' ? desc : asc;
        const orderBy = order(query.sort ? this.key(query.sort) : this.requiredPrimaryKey());

        const SubTable = this.pool
            .select({
                response: CoreEventResponse.response,
                events: sql`JSON_AGG(core_entity_response.event ORDER BY core_entity_response.event)`.as('events'),
            })
            .from(CoreEventResponse)
            .groupBy(CoreEventResponse.response)
            .as('events');

        const pgres = await this.pool
            .select({
                count: sql<string>`count(*) OVER()`.as('count'),
                item: CoreFormResponse,
                events: sql`COALESCE(${SubTable.events}, '[]'::JSON)`.as('events'),
            })
            .from(CoreFormResponse)
            .leftJoin(SubTable, eq(CoreFormResponse.id, SubTable.response))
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
                        ...t.item,
                        events: t.events as string[],
                    };
                }),
            };
        }
    }

    /** List Responses submitted against a Form and/or linked to a Core Event */
    async filtered(query: Omit<GenericListInput, 'where'> & {
        form?: string;
        event?: string;
    }): Promise<GenericList<Static<typeof CoreFormResponseResponse>>> {
        const { form, event, ...list } = query;

        const where: SQL[] = [];

        if (form !== undefined) {
            where.push(sql`form = ${form}`);
        }

        if (event !== undefined) {
            where.push(sql`EXISTS (
                SELECT 1
                FROM core_entity_response
                WHERE core_entity_response.response = core_form_response.id
                AND core_entity_response.event = ${event}
            )`);
        }

        return await this.augmented_list({
            ...list,
            where: where.length ? sql.join(where, sql` AND `) : undefined,
        });
    }

    /** The subset of the given Forms that a Core Event has a linked Response for */
    async answered(forms: string[], event: string): Promise<Set<string>> {
        const pgres = await this.pool
            .select({ form: CoreFormResponse.form })
            .from(CoreFormResponse)
            .innerJoin(CoreEventResponse, eq(CoreEventResponse.response, CoreFormResponse.id))
            .where(and(
                inArray(CoreFormResponse.form, forms),
                eq(CoreEventResponse.event, event),
            ));

        return new Set(pgres.map(r => r.form));
    }

    /**
     * Is a Form tied to a Core Event - the Event already has a Response to it,
     * or it is attached to a Column of a Board the Event sits on or of one of
     * the given Channels
     */
    async tied(form: string, event: string, channels: number[]): Promise<boolean> {
        const channel = channels.length
            ? sql`core_entity_board.channel IN (${sql.join(channels.map(c => sql`${c}`), sql`, `)})`
            : sql`False`;

        const pgres = await this.pool.execute<{ tied: boolean }>(sql`
            SELECT (
                EXISTS (
                    SELECT 1
                    FROM core_entity_response
                        INNER JOIN core_form_response
                            ON core_form_response.id = core_entity_response.response
                    WHERE core_form_response.form = ${form}
                    AND core_entity_response.event = ${event}
                ) OR EXISTS (
                    SELECT 1
                    FROM core_form_column
                        INNER JOIN core_entity_board_column
                            ON core_entity_board_column.id = core_form_column."column"
                        INNER JOIN core_entity_board
                            ON core_entity_board.id = core_entity_board_column.board
                    WHERE core_form_column.form = ${form}
                    AND (
                        ${channel}
                        OR EXISTS (
                            SELECT 1
                            FROM core_entity_board_event
                            WHERE core_entity_board_event.board = core_entity_board.id
                            AND core_entity_board_event.event = ${event}
                        )
                    )
                )
            ) AS tied
        `);

        return pgres[0]?.tied === true;
    }

    async update(id: string, input: {
        response: Record<string, unknown>;
    }) {
        return await this.commit(id, {
            ...input,
            updated: sql`Now()`,
        });
    }

    /** Replace the Core Events a Response is linked to */
    async setEvents(response: string, events: string[]): Promise<void> {
        await this.pool.delete(CoreEventResponse)
            .where(eq(CoreEventResponse.response, response));

        if (events.length > 0) {
            await this.pool.insert(CoreEventResponse)
                .values(events.map(event => ({ event, response })));
        }
    }
}
