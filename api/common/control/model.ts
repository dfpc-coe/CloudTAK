import Err from '@openaddresses/batch-error';
import type { GenericID } from '@openaddresses/batch-generic';
import { isOwner } from '../access.js';
import type { Requester } from '../access.js';

export type Denied = {
    status: number;
    message: string;
};

/**
 * Loads the rows of one model. `from` takes whoever is asking and refuses rows
 * they may not have - `fromUnchecked` is for callers that have nobody to check
 */
export default abstract class ModelControl<Row, Scope, ID = GenericID> {
    readonly #load: (id: ID) => Promise<Row>;

    constructor(load: (id: ID) => Promise<Row>) {
        this.#load = load;
    }

    protected abstract ensure(scope: Scope, row: Row): void | Promise<void>;

    async from(scope: Scope, id: ID): Promise<Row> {
        const row = await this.#load(id);

        await this.ensure(scope, row);

        return row;
    }

    async fromUnchecked(id: ID): Promise<Row> {
        return await this.#load(id);
    }
}

/** Rows that each belong to a single user - anyone else, System Admins included, is refused */
export class OwnedControl<Row extends { username: string | null }, ID = GenericID> extends ModelControl<Row, Requester, ID> {
    readonly #denied: Denied;

    constructor(load: (id: ID) => Promise<Row>, denied: Denied) {
        super(load);
        this.#denied = denied;
    }

    protected ensure(user: Requester, row: Row): void {
        if (!isOwner(user, row)) throw new Err(this.#denied.status, null, this.#denied.message);
    }
}

/** Rows only System Admins may load */
export class AdminControl<Row, ID = GenericID> extends ModelControl<Row, Requester, ID> {
    protected ensure(user: Requester): void {
        if (!user.is_admin()) throw new Err(401, null, 'User must be a System Administrator to access this resource');
    }
}

/** Rows every signed in user may load */
export class SharedControl<Row, ID = GenericID> extends ModelControl<Row, Requester, ID> {
    protected ensure(): void {}
}

/** Rows nested beneath a parent the caller has already been authorized for */
export class ChildControl<Row, Parent, ID = GenericID> extends ModelControl<Row, Parent, ID> {
    readonly #parent: (row: Row) => Parent | null;
    readonly #denied: (parent: Parent) => Denied;

    constructor(load: (id: ID) => Promise<Row>, parent: (row: Row) => Parent | null, denied: (parent: Parent) => Denied) {
        super(load);
        this.#parent = parent;
        this.#denied = denied;
    }

    protected ensure(parent: Parent, row: Row): void {
        if (this.#parent(row) !== parent) {
            const denied = this.#denied(parent);
            throw new Err(denied.status, null, denied.message);
        }
    }
}
