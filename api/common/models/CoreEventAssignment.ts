import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import { CoreEventAssignment } from '../schema.js';

export default class CoreEventAssignmentModel extends Modeler<typeof CoreEventAssignment> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, CoreEventAssignment);
    }

    /** Point every Assignment reporting to `from` at `to` */
    async reparent(from: string, to: string | null): Promise<void> {
        await this.pool.update(this.generic)
            .set({ parent: to })
            .where(eq(this.generic.parent, from));
    }
}
