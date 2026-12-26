import Modeler, { GenericList, GenericListInput } from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import type { InferInsertModel, InferSelectModel, SQL } from 'drizzle-orm';
import { CoreEntityTimeline } from '../schema.js';
import type { CoreEntityTimeline_Type } from '../enums.js';

type Row = InferSelectModel<typeof CoreEntityTimeline>;

/** Whose entries may be changed - those of a user, or those written by a token of a Connection */
export type TimelineAuthor = { username: string } | { connection: number | null };

export default class CoreEntityTimelineModel extends Modeler<typeof CoreEntityTimeline> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, CoreEntityTimeline);
    }

    /** Entries of an Entity matching the text filter, optionally of a single type */
    async filtered(entity: string, query: Omit<GenericListInput, 'where'> & {
        filter: string;
        type?: CoreEntityTimeline_Type;
    }): Promise<GenericList<Row>> {
        const { filter, type, ...page } = query;

        return await this.list({
            ...page,
            where: sql`
                entity = ${entity}
                AND (body ~* ${filter} OR author ~* ${filter})
                AND ${type === undefined ? sql`True` : sql`type = ${type}`}
            `,
        });
    }

    /** Number of entries of each type present on the Entity matching the text filter */
    async counts(entity: string, filter: string): Promise<Array<{ type: CoreEntityTimeline_Type; count: number }>> {
        return await this.pool.select({
            type: CoreEntityTimeline.type,
            count: sql<number>`count(*)::int`,
        })
            .from(CoreEntityTimeline)
            .where(sql`entity = ${entity} AND (body ~* ${filter} OR author ~* ${filter})`)
            .groupBy(CoreEntityTimeline.type);
    }

    /**
     * Insert entries in one transaction - those with an external_id already present on their Entity are updated in place.
     * `author` limits the update to entries written by that author
     */
    async upsertMany(values: Array<InferInsertModel<typeof CoreEntityTimeline>>, author?: TimelineAuthor): Promise<Array<Row>> {
        let setWhere: SQL | undefined;
        if (author && 'username' in author) {
            setWhere = eq(CoreEntityTimeline.username, author.username);
        } else if (author) {
            setWhere = author.connection === null ? sql`False` : eq(CoreEntityTimeline.connection, author.connection);
        }

        return await this.pool.transaction(async (tx) => {
            const written: Array<Row> = [];

            const keyed = values.filter(v => v.external_id);
            if (keyed.length) {
                const rows = await tx.insert(CoreEntityTimeline)
                    .values(keyed)
                    .onConflictDoUpdate({
                        target: [CoreEntityTimeline.entity, CoreEntityTimeline.external_id],
                        targetWhere: sql`external_id IS NOT NULL`,
                        set: {
                            updated: sql`Now()`,
                            occurred: sql`excluded.occurred`,
                            type: sql`excluded.type`,
                            username: sql`excluded.username`,
                            connection: sql`excluded.connection`,
                            layer: sql`excluded.layer`,
                            author: sql`excluded.author`,
                            body: sql`excluded.body`,
                            metadata: sql`excluded.metadata`,
                        },
                        setWhere,
                    })
                    .returning();

                if (rows.length !== keyed.length) {
                    throw new Err(403, null, 'Only the author of a Timeline entry may change it');
                }

                written.push(...rows);
            }

            const unkeyed = values.filter(v => !v.external_id);
            if (unkeyed.length) {
                written.push(...await tx.insert(CoreEntityTimeline).values(unkeyed).returning());
            }

            return written;
        });
    }
}
