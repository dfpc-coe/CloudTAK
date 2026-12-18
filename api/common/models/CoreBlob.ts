import Err from '@openaddresses/batch-error';
import Modeler, { GenericList, GenericListInput } from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, and } from 'drizzle-orm';
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import { CoreBlob, CoreEntityBlob } from '../schema.js';

type Row = InferSelectModel<typeof CoreBlob>;

export default class CoreBlobModel extends Modeler<typeof CoreBlob> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, CoreBlob);
    }

    /** Blobs linked to an Entity matching the text filter */
    async filtered(entity: string, query: Omit<GenericListInput, 'where'> & {
        filter: string;
    }): Promise<GenericList<Row>> {
        const { filter, ...page } = query;

        return await this.list({
            ...page,
            where: sql`
                (name ~* ${filter} OR remarks ~* ${filter})
                AND EXISTS (
                    SELECT 1
                    FROM core_entity_blob
                    WHERE core_entity_blob.blob = core_blob.id
                    AND core_entity_blob.entity = ${entity}
                )
            `,
        });
    }

    /** Load a Blob that is linked to the Entity */
    async linked(entity: string, blob: string): Promise<Row> {
        const rows = await this.pool
            .select({ item: CoreBlob })
            .from(CoreBlob)
            .innerJoin(CoreEntityBlob, eq(CoreEntityBlob.blob, CoreBlob.id))
            .where(and(eq(CoreBlob.id, blob), eq(CoreEntityBlob.entity, entity)))
            .limit(1);

        if (rows.length !== 1) throw new Err(404, null, 'Blob does not belong to this Entity');

        return rows[0].item;
    }

    /** Create a Blob linked to an Entity */
    async generateLinked(entity: string, values: InferInsertModel<typeof CoreBlob>): Promise<Row> {
        return await this.pool.transaction(async (tx) => {
            const [blob] = await tx.insert(CoreBlob).values(values).returning();
            await tx.insert(CoreEntityBlob).values({ entity, blob: blob.id });
            return blob;
        });
    }

    async unlink(entity: string, blob: string): Promise<void> {
        await this.pool.delete(CoreEntityBlob)
            .where(and(eq(CoreEntityBlob.entity, entity), eq(CoreEntityBlob.blob, blob)));
    }

    /** IDs of the Blobs that no Entity links to, optionally limited to a single Blob */
    async unlinked(blob?: string): Promise<string[]> {
        const rows = await this.pool
            .select({ id: CoreBlob.id })
            .from(CoreBlob)
            .where(and(
                blob === undefined ? undefined : eq(CoreBlob.id, blob),
                sql`NOT EXISTS (SELECT 1 FROM core_entity_blob WHERE core_entity_blob.blob = core_blob.id)`,
            ));

        return rows.map(r => r.id);
    }
}
