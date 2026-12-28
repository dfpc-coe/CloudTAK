import Err from '@openaddresses/batch-error';
import Modeler, { GenericList, GenericListInput } from '@openaddresses/batch-generic';
import { Static } from '@sinclair/typebox';
import { CoreFormResponse } from '../types.js';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { CoreForm, CoreFormChannel, CoreFormColumn, CoreEventBoard, CoreEventBoardColumn } from '../schema.js';
import { SQL, is, sql, eq, asc, desc } from 'drizzle-orm';

export default class CoreFormModel extends Modeler<typeof CoreForm> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, CoreForm);
    }

    async augmented_from(id: unknown): Promise<Static<typeof CoreFormResponse>> {
        const SubTable = this.pool
            .select({
                form: CoreFormChannel.form,
                channels: sql`JSON_AGG(core_form_channel.channel::BIGINT ORDER BY core_form_channel.channel::BIGINT)`.as('channels'),
            })
            .from(CoreFormChannel)
            .groupBy(CoreFormChannel.form)
            .as('channels');

        const pgres = await this.pool
            .select({
                form: CoreForm,
                channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
            })
            .from(CoreForm)
            .leftJoin(SubTable, eq(CoreForm.id, SubTable.form))
            .where(is(id, SQL) ? id as SQL<unknown> : eq(this.requiredPrimaryKey(), id))
            .limit(1);

        if (pgres.length !== 1) throw new Err(404, null, `Item Not Found`);

        return {
            ...pgres[0].form,
            channels: pgres[0].channels as number[],
        };
    }

    async augmented_list(query: GenericListInput = {}): Promise<GenericList<Static<typeof CoreFormResponse>>> {
        const order = query.order && query.order === 'desc' ? desc : asc;
        const orderBy = order(query.sort ? this.key(query.sort) : this.requiredPrimaryKey());

        const SubTable = this.pool
            .select({
                form: CoreFormChannel.form,
                channels: sql`JSON_AGG(core_form_channel.channel::BIGINT ORDER BY core_form_channel.channel::BIGINT)`.as('channels'),
            })
            .from(CoreFormChannel)
            .groupBy(CoreFormChannel.form)
            .as('channels');

        const pgres = await this.pool
            .select({
                count: sql<string>`count(*) OVER()`.as('count'),
                form: CoreForm,
                channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
            })
            .from(CoreForm)
            .leftJoin(SubTable, eq(CoreForm.id, SubTable.form))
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
                        ...t.form,
                        channels: t.channels as number[],
                    };
                }),
            };
        }
    }

    /**
     * List Forms by name, optionally narrowed to those shared with any of the given
     * channels and to those visible to a user - their own or shared with their channels
     */
    async filtered(query: Omit<GenericListInput, 'where'> & {
        filter: string;
        channels?: number[];
        visible?: {
            username: string;
            channels: number[];
        };
    }): Promise<GenericList<Static<typeof CoreFormResponse>>> {
        const { filter, channels, visible, ...list } = query;

        const where: SQL[] = [sql`name ~* ${filter}`];

        if (visible && visible.channels.length) {
            where.push(sql`(
                username = ${visible.username}
                OR EXISTS (
                    SELECT 1
                    FROM core_form_channel
                    WHERE core_form_channel.form = core_form.id
                    AND core_form_channel.channel IN ${visible.channels}
                )
            )`);
        } else if (visible) {
            where.push(sql`username = ${visible.username}`);
        }

        if (channels && channels.length) {
            where.push(sql`EXISTS (
                SELECT 1
                FROM core_form_channel
                WHERE core_form_channel.form = core_form.id
                AND core_form_channel.channel IN ${channels}
            )`);
        }

        return await this.augmented_list({
            ...list,
            where: sql.join(where, sql` AND `),
        });
    }

    async augmented_in(ids: string[]): Promise<Array<Static<typeof CoreFormResponse>>> {
        if (!ids.length) return [];

        const list = await this.augmented_list({
            limit: ids.length,
            where: sql`id IN ${ids}`,
        });

        return list.items;
    }

    async update(id: string, input: {
        name?: string;
        description?: string;
        schema?: Record<string, unknown>;
    }) {
        return await this.commit(id, {
            ...input,
            updated: sql`Now()`,
        });
    }

    /** Replace the TAK Channels a Form is shared with */
    /** Replace the sharing of a Form, detaching it from the Board Columns of Channels it is no longer shared with */
    async setChannels(form: string, channels: number[]): Promise<void> {
        await this.pool.delete(CoreFormChannel)
            .where(eq(CoreFormChannel.form, form));

        if (channels.length > 0) {
            await this.pool.insert(CoreFormChannel)
                .values(channels.map(ch => ({
                    form,
                    channel: BigInt(ch),
                })));
        }

        await this.pool.delete(CoreFormColumn)
            .where(sql`
                ${CoreFormColumn.form} = ${form}
                AND NOT EXISTS (
                    SELECT 1
                        FROM ${CoreEventBoardColumn}
                            INNER JOIN ${CoreEventBoard}
                                ON ${CoreEventBoardColumn.board} = ${CoreEventBoard.id}
                            INNER JOIN ${CoreFormChannel}
                                ON ${CoreFormChannel.channel} = ${CoreEventBoard.channel}
                        WHERE ${CoreEventBoardColumn.id} = ${CoreFormColumn.column}
                            AND ${CoreFormChannel.form} = ${form}
                )
            `);
    }
}
