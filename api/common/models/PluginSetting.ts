import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, and, ne } from 'drizzle-orm';
import { PluginSetting } from '../schema.js';

export type PluginSettingUsage = {
    keys: number;
    size: number;
};

const summary = {
    key: PluginSetting.key,
    created: PluginSetting.created,
    updated: PluginSetting.updated,
    size: PluginSetting.size,
    username: PluginSetting.username,
};

// Selected as text because the jsonb column type re-parses string values
const columns = {
    ...summary,
    value: sql<string>`${PluginSetting.value}::TEXT`,
};

export default class PluginSettingModel extends Modeler<typeof PluginSetting> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, PluginSetting);
    }

    async summaries(plugin: string) {
        return await this.pool.select(summary)
            .from(this.generic)
            .where(eq(this.generic.plugin, plugin))
            .orderBy(this.generic.key);
    }

    /** @returns the Setting with its value as JSON text, or undefined when the key is not set */
    async get(plugin: string, key: string) {
        const [setting] = await this.pool.select(columns)
            .from(this.generic)
            .where(and(
                eq(this.generic.plugin, plugin),
                eq(this.generic.key, key),
            ));

        return setting;
    }

    /**
     * Create or replace a Setting
     *
     * @param setting.value - JSON text
     * @param check         - Given what the Plugin's other keys use, throws to refuse the write
     */
    async put(setting: {
        plugin: string;
        key: string;
        value: string;
        size: number;
        username: string;
    }, check: (used: PluginSettingUsage) => void) {
        return await this.pool.transaction(async (tx) => {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`plugin_setting:${setting.plugin}`}::TEXT))`);

            const [used] = await tx.select({
                keys: sql<number>`Count(*)::INT`,
                size: sql<number>`Coalesce(Sum(${this.generic.size}), 0)::INT`,
            })
                .from(this.generic)
                .where(and(
                    eq(this.generic.plugin, setting.plugin),
                    ne(this.generic.key, setting.key),
                ));

            check(used);

            const [row] = await tx.insert(this.generic)
                .values({
                    ...setting,
                    value: sql`${setting.value}::TEXT::JSONB`,
                })
                .onConflictDoUpdate({
                    target: [this.generic.plugin, this.generic.key],
                    set: {
                        value: sql`${setting.value}::TEXT::JSONB`,
                        size: setting.size,
                        username: setting.username,
                        updated: sql`Now()`,
                    },
                })
                .returning(columns);

            return row;
        });
    }

    /** @returns false when the key was not set */
    async remove(plugin: string, key: string): Promise<boolean> {
        const deleted = await this.pool.delete(this.generic)
            .where(and(
                eq(this.generic.plugin, plugin),
                eq(this.generic.key, key),
            ))
            .returning({ key: this.generic.key });

        return deleted.length > 0;
    }
}
