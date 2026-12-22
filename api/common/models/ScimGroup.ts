import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import Err from '@openaddresses/batch-error';
import { sql, eq, ne, and, or, not, count, inArray, notInArray, isNotNull } from 'drizzle-orm';
import type { InferSelectModel, SQL } from 'drizzle-orm';
import { ScimGroup, ScimGroupMember, Profile } from '../schema.js';
import type { ScimGroupDirection } from '../enums.js';

export type TakGroup = {
    bitpos: number;
    name: string;
    type: string;
    description: string;
};

export type ScimGroupValues = {
    display_name: string;
    external_id: string | null;
    name: string;
    direction: ScimGroupDirection;
    bitpos?: number | null;
    type?: string;
    description?: string;
};

type Transaction = Parameters<Parameters<PostgresJsDatabase<Record<string, unknown>>['transaction']>[0]>[0];

const BATCH = 1000;

function batches<T>(items: Array<T>): Array<Array<T>> {
    const list: Array<Array<T>> = [];
    for (let i = 0; i < items.length; i += BATCH) list.push(items.slice(i, i + BATCH));
    return list;
}

function isUniqueViolation(err: unknown): boolean {
    const cause = err instanceof Error ? err.cause : undefined;
    return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === '23505';
}

export default class ScimGroupModel extends Modeler<typeof ScimGroup> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, ScimGroup);
    }

    /** A Group an Identity Provider provisioned, by ID */
    async fromId(id: string): Promise<InferSelectModel<typeof ScimGroup> | undefined> {
        return await this.#provisioned(eq(this.generic.id, id));
    }

    /** A Group an Identity Provider provisioned, by display name */
    async fromDisplayName(display_name: string): Promise<InferSelectModel<typeof ScimGroup> | undefined> {
        return await this.#provisioned(eq(this.generic.display_name, display_name));
    }

    /** A Group an Identity Provider provisioned, by external ID */
    async fromExternal(external_id: string): Promise<InferSelectModel<typeof ScimGroup> | undefined> {
        return await this.#provisioned(eq(this.generic.external_id, external_id));
    }

    async #provisioned(where: SQL): Promise<InferSelectModel<typeof ScimGroup> | undefined> {
        const groups = await this.pool.select()
            .from(this.generic)
            .where(and(where, eq(this.generic.provisioned, true)))
            .limit(1);

        return groups[0];
    }

    /** Page through the Groups an Identity Provider provisioned in display name order */
    async page(query: {
        limit: number;
        offset: number;
    }) {
        const [{ total }] = await this.pool
            .select({ total: count() })
            .from(this.generic)
            .where(eq(this.generic.provisioned, true));

        const items = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.provisioned, true))
            .orderBy(this.generic.display_name)
            .limit(query.limit)
            .offset(query.offset);

        return { total, items };
    }

    /** Usernames of the members of each of the given Groups, by Group ID */
    async members(groups: Array<string>): Promise<Map<string, Array<string>>> {
        const members = new Map<string, Array<string>>(groups.map(group => [group, []]));

        if (!groups.length) return members;

        const rows = await this.pool.select()
            .from(ScimGroupMember)
            .where(inArray(ScimGroupMember.group, groups))
            .orderBy(ScimGroupMember.username);

        for (const row of rows) {
            members.get(row.group)?.push(row.username);
        }

        return members;
    }

    async #addMembers(tx: Transaction, group: string, usernames: Array<string>): Promise<void> {
        for (const batch of batches(usernames)) {
            await tx.insert(ScimGroupMember)
                .select(
                    tx.select({
                        group: sql<string>`${group}::uuid`.as('group'),
                        username: Profile.username,
                    })
                        .from(Profile)
                        .where(inArray(Profile.username, batch)),
                )
                .onConflictDoNothing();
        }
    }

    /** Add and then remove members of a Group - usernames without a Profile are ignored */
    async changeMembers(group: string, changes: {
        add: Array<string>;
        remove: Array<string>;
    }): Promise<InferSelectModel<typeof ScimGroup>> {
        return await this.pool.transaction(async (tx) => {
            await this.#addMembers(tx, group, changes.add);

            for (const batch of batches(changes.remove)) {
                await tx.delete(ScimGroupMember)
                    .where(and(
                        eq(ScimGroupMember.group, group),
                        inArray(ScimGroupMember.username, batch),
                    ));
            }

            const groups = await tx.update(this.generic)
                .set({ updated: sql`Now()` })
                .where(eq(this.generic.id, group))
                .returning();

            if (!groups.length) throw new Err(404, null, 'Group not found');

            return groups[0];
        });
    }

    /**
     * Write a Group an Identity Provider provisions and make its members exactly the given
     * usernames - usernames without a Profile are ignored. Without an ID the Group of
     * that display name is written, replacing one mirrored from the TAK Server
     */
    async store(
        id: string | undefined,
        values: ScimGroupValues,
        usernames: Array<string>,
    ): Promise<InferSelectModel<typeof ScimGroup>> {
        try {
            return await this.pool.transaction(async (tx) => {
                await tx.delete(this.generic)
                    .where(and(
                        eq(this.generic.display_name, values.display_name),
                        eq(this.generic.provisioned, false),
                    ));

                const set = { ...values, provisioned: true, updated: sql`Now()` };

                const groups = id
                    ? await tx.update(this.generic)
                        .set(set)
                        .where(eq(this.generic.id, id))
                        .returning()
                    : await tx.insert(this.generic)
                        .values({ ...values, provisioned: true })
                        .onConflictDoUpdate({ target: this.generic.display_name, set })
                        .returning();

                if (!groups.length) throw new Err(404, null, 'Group not found');

                const group = groups[0];

                await tx.delete(ScimGroupMember)
                    .where(eq(ScimGroupMember.group, group.id));

                await this.#addMembers(tx, group.id, usernames);

                return group;
            });
        } catch (err) {
            if (isUniqueViolation(err)) {
                throw new Err(409, err instanceof Error ? err : null, `Group ${values.display_name} conflicts with an existing Group`);
            }

            throw err;
        }
    }

    /** What the TAK Server last reported for a TAK Server Group name */
    async takFields(name: string): Promise<Pick<InferSelectModel<typeof ScimGroup>, 'bitpos' | 'type' | 'description'>> {
        const groups = await this.pool.select({
            bitpos: this.generic.bitpos,
            type: this.generic.type,
            description: this.generic.description,
        })
            .from(this.generic)
            .where(and(eq(this.generic.name, name), isNotNull(this.generic.bitpos)))
            .limit(1);

        return groups[0] || { bitpos: null, type: '', description: '' };
    }

    /**
     * Remove the Groups that do not belong while an Identity Provider does (`provisioned`)
     * or does not provision them - Groups mirrored from the TAK Server and Groups of an
     * Identity Provider are never mixed, nor are provisioned Groups of another prefix kept
     */
    async reset(provisioned: boolean, prefix: string): Promise<void> {
        await this.pool.delete(this.generic)
            .where(or(
                ne(this.generic.provisioned, provisioned),
                provisioned ? not(sql`starts_with(${this.generic.display_name}, ${prefix})`) : undefined,
            ));
    }

    /**
     * Set what the TAK Server reports on the Groups of each TAK Server Group name,
     * a Group the TAK Server does not report loses its bitpos
     */
    async augment(groups: Array<TakGroup>): Promise<void> {
        await this.pool.transaction(async (tx) => {
            for (const batch of batches(groups)) {
                const values = sql.join(batch.map(group => sql`(${group.name}::text, ${group.bitpos}::integer, ${group.type}::text, ${group.description}::text)`), sql`, `);

                await tx.execute(sql`
                    UPDATE ${this.generic} AS g
                        SET
                            bitpos = v.bitpos,
                            type = v.type,
                            description = v.description
                        FROM (VALUES ${values}) AS v(name, bitpos, type, description)
                        WHERE
                            g.name = v.name
                            AND (g.bitpos, g.type, g.description) IS DISTINCT FROM (v.bitpos, v.type, v.description)
                `);
            }

            await tx.update(this.generic)
                .set({ bitpos: null })
                .where(and(
                    isNotNull(this.generic.bitpos),
                    notInArray(this.generic.name, groups.map(group => group.name)),
                ));
        });
    }

    /**
     * Make the mirrored Groups exactly the TAK Server Groups, each named
     * `<prefix><TAK Server Group>` - Groups of an Identity Provider are left alone
     */
    async replace(prefix: string, groups: Array<TakGroup>): Promise<void> {
        await this.pool.transaction(async (tx) => {
            for (const batch of batches(groups)) {
                await tx.insert(this.generic)
                    .values(batch.map(group => ({
                        display_name: `${prefix}${group.name}`,
                        name: group.name,
                        bitpos: group.bitpos,
                        type: group.type,
                        description: group.description,
                    })))
                    .onConflictDoUpdate({
                        target: this.generic.display_name,
                        set: {
                            name: sql`excluded.name`,
                            bitpos: sql`excluded.bitpos`,
                            type: sql`excluded.type`,
                            description: sql`excluded.description`,
                            updated: sql`Now()`,
                        },
                        setWhere: and(
                            eq(this.generic.provisioned, false),
                            sql`(${this.generic.name}, ${this.generic.bitpos}, ${this.generic.type}, ${this.generic.description}) IS DISTINCT FROM (excluded.name, excluded.bitpos, excluded.type, excluded.description)`,
                        ),
                    });
            }

            await tx.delete(this.generic)
                .where(and(
                    eq(this.generic.provisioned, false),
                    notInArray(this.generic.display_name, groups.map(group => `${prefix}${group.name}`)),
                ));
        });
    }
}
