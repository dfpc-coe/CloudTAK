import { Pool } from '@openaddresses/batch-generic';
import { ProfileSetting } from '../schema.js';
import { eq, and, inArray } from 'drizzle-orm';
import * as pgtypes from '../schema.js';

export default class ProfileConfigModel {
    pool: Pool<typeof pgtypes>;

    constructor(pool: Pool<typeof pgtypes>) {
        this.pool = pool;
    }

    async from(username: string): Promise<Record<string, unknown>> {
        const settings = await this.pool
            .select()
            .from(ProfileSetting)
            .where(eq(ProfileSetting.username, username));

        const config: Record<string, unknown> = {};
        for (const setting of settings) {
            try {
                config[setting.key] = JSON.parse(setting.value);
            } catch {
                config[setting.key] = setting.value;
            }
        }
        return config;
    }

    /** The given settings of each of the given users, by username - unset settings are omitted */
    async fromMany(usernames: Array<string>, keys: Array<string>): Promise<Map<string, Record<string, unknown>>> {
        const configs = new Map<string, Record<string, unknown>>(usernames.map(username => [username, {}]));

        if (!usernames.length || !keys.length) return configs;

        const settings = await this.pool
            .select()
            .from(ProfileSetting)
            .where(and(
                inArray(ProfileSetting.username, usernames),
                inArray(ProfileSetting.key, keys),
            ));

        for (const setting of settings) {
            const config = configs.get(setting.username);
            if (!config) continue;

            try {
                config[setting.key] = JSON.parse(setting.value);
            } catch {
                config[setting.key] = setting.value;
            }
        }

        return configs;
    }

    async commit(username: string, config: Record<string, unknown>): Promise<Record<string, unknown>> {
        const timestamp = new Date().toISOString();

        for (const key of Object.keys(config)) {
            const raw = config[key];
            if (raw === undefined) continue;
            const value = typeof raw === 'string' ? raw : JSON.stringify(raw);

            await this.pool.insert(ProfileSetting)
                .values({
                    username,
                    key,
                    value,
                    updated: timestamp,
                })
                .onConflictDoUpdate({
                    target: [ProfileSetting.username, ProfileSetting.key],
                    set: { value, updated: timestamp },
                });
        }

        return this.from(username);
    }
}
