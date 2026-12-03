import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { eq, inArray } from 'drizzle-orm';
import { Iconset, Icon, ProfileFile, BasemapVector } from '../schema.js';

/** Either the pool or a transaction on it */
type Db = Pick<PostgresJsDatabase<Record<string, unknown>>, 'select' | 'update' | 'delete'>;

export default class IconsetModel extends Modeler<typeof Iconset> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Iconset);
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
