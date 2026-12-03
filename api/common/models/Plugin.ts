import Modeler, { Param } from '@openaddresses/batch-generic';
import type { GenericListInput } from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq } from 'drizzle-orm';
import { Plugin } from '../schema.js';

export default class PluginModel extends Modeler<typeof Plugin> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Plugin);
    }

    async filtered(query: Omit<GenericListInput, 'where'> & {
        filter: string;
        enabled?: boolean;
    }) {
        const { filter, enabled, ...list } = query;

        return await this.list({
            ...list,
            where: sql`
                name ~* ${filter}
                AND (${Param(enabled)}::BOOLEAN IS NULL OR ${Param(enabled)}::BOOLEAN = enabled)
            `,
        });
    }

    async byName(name: string) {
        const [plugin] = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.name, name))
            .limit(1);

        return plugin;
    }
}
