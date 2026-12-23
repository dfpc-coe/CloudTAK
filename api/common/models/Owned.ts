import Modeler from '@openaddresses/batch-generic';
import type { GenericID, GenericTable } from '@openaddresses/batch-generic';
import Err from '@openaddresses/batch-error';
import type { InferSelectModel } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { isOwner } from '../access.js';
import type { Requester } from '../access.js';

export type Denied = {
    status: number;
    message: string;
};

/** A table of rows that each belong to a single user */
export default class OwnedModeler<T extends GenericTable> extends Modeler<T> {
    denied: Denied;

    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
        generic: T,
        denied: Denied,
    ) {
        super(pool, generic);
        this.denied = denied;
    }

    /** Load a row for its owner - anyone else, System Admins included, is refused */
    async fromOwned(user: Requester, id: GenericID, denied: Denied = this.denied): Promise<InferSelectModel<T>> {
        const row = await this.from(id);

        if (!isOwner(user, row as { username: string | null })) {
            throw new Err(denied.status, null, denied.message);
        }

        return row;
    }
}
