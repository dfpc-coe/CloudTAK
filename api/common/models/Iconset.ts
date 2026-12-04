import Modeler from '@openaddresses/batch-generic';
import type { GenericListInput } from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, inArray } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { Iconset, Icon, ProfileFile, ProfileFileChannel, BasemapVector } from '../schema.js';
import type { ResourceCreationScope } from '../auth.js';
import type { Db } from './utils.js';

export default class IconsetModel extends Modeler<typeof Iconset> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Iconset);
    }

    /** Limit to Server (unowned) or User (owned) resources */
    static scope(scope?: `${ResourceCreationScope}`): SQL {
        if (scope === 'server') {
            return sql`username IS NULL`;
        } else if (scope === 'user') {
            return sql`username IS NOT NULL`;
        }

        return sql`True`;
    }

    /** Selectable Iconsets: Server Iconsets and those owned by the user, excluding internal ones */
    async filtered(query: Omit<GenericListInput, 'where'> & {
        filter: string;
        username: string;
        scope?: `${ResourceCreationScope}`;
    }) {
        const { filter, username, scope, ...list } = query;

        return await this.list({
            ...list,
            where: sql`
                name ~* ${filter}
                AND (username IS NULL OR username = ${username})
                AND username_internal = False
                AND ${IconsetModel.scope(scope)}
            `,
        });
    }

    async exists(uid: string): Promise<boolean> {
        const rows = await this.pool.select({ uid: Iconset.uid }).from(Iconset).where(eq(Iconset.uid, uid)).limit(1);

        return rows.length > 0;
    }

    async touch(uid: string) {
        return await this.commit(uid, {
            updated: sql`Now()`,
        });
    }

    /** Channels that Files using the Iconset are shared with */
    async sharedChannels(uid: string): Promise<bigint[]> {
        const shared = await this.pool
            .selectDistinct({ channel: ProfileFileChannel.channel })
            .from(ProfileFileChannel)
            .innerJoin(ProfileFile, eq(ProfileFile.id, ProfileFileChannel.file))
            .where(eq(ProfileFile.iconset, uid));

        return shared.map(row => row.channel);
    }

    async uidsFor(username: string, db: Db = this.pool): Promise<string[]> {
        const iconsets = await db.select({ uid: this.generic.uid })
            .from(this.generic)
            .where(eq(this.generic.username, username));

        return iconsets.map(iconset => iconset.uid);
    }

    /** Clear file and vector basemap references ahead of iconset deletion */
    async detach(iconsets: string[], db: Db = this.pool): Promise<void> {
        if (!iconsets.length) return;
        await db.update(ProfileFile).set({ iconset: null }).where(inArray(ProfileFile.iconset, iconsets));
        await db.update(BasemapVector).set({ iconset: null }).where(inArray(BasemapVector.iconset, iconsets));
    }

    /** Delete every Iconset owned by a user along with the Icons of the given iconsets */
    async eraseUser(username: string, iconsets: string[], db: Db = this.pool): Promise<void> {
        await db.delete(Icon).where(inArray(Icon.iconset, iconsets));
        await db.delete(this.generic).where(eq(this.generic.username, username));
    }
}
