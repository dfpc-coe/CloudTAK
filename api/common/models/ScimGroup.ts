import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, and, or, count, inArray, notInArray, isNotNull } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import { ScimGroup, ScimGroupMember, Profile } from '../schema.js';

export type TakGroup = {
    bitpos: number;
    name: string;
    type: string;
    description: string;
};

export default class ScimGroupModel extends Modeler<typeof ScimGroup> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, ScimGroup);
    }

    async fromId(id: string): Promise<InferSelectModel<typeof ScimGroup> | undefined> {
        const groups = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.id, id))
            .limit(1);

        return groups[0];
    }

    async fromDisplayName(display_name: string): Promise<InferSelectModel<typeof ScimGroup> | undefined> {
        const groups = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.display_name, display_name))
            .limit(1);

        return groups[0];
    }

    async fromExternal(external_id: string): Promise<InferSelectModel<typeof ScimGroup> | undefined> {
        const groups = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.external_id, external_id))
            .limit(1);

        return groups[0];
    }

    /** Page through Groups in display name order */
    async page(query: {
        limit: number;
        offset: number;
    }) {
        const [{ total }] = await this.pool
            .select({ total: count() })
            .from(this.generic);

        const items = await this.pool.select()
            .from(this.generic)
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

    /** Make the members of a Group exactly the given usernames - usernames without a Profile are ignored */
    async setMembers(group: string, usernames: Array<string>): Promise<void> {
        await this.pool.transaction(async (tx) => {
            await tx.delete(ScimGroupMember)
                .where(and(
                    eq(ScimGroupMember.group, group),
                    usernames.length ? notInArray(ScimGroupMember.username, usernames) : undefined,
                ));

            if (!usernames.length) return;

            await tx.insert(ScimGroupMember)
                .select(
                    tx.select({
                        group: sql<string>`${group}::uuid`.as('group'),
                        username: Profile.username,
                    })
                        .from(Profile)
                        .where(inArray(Profile.username, usernames)),
                )
                .onConflictDoNothing();
        });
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
     * Set what the TAK Server reports on the Groups that map to its TAK Server Groups,
     * a Group the TAK Server does not report loses its bitpos
     */
    async augment(groups: Array<TakGroup>): Promise<void> {
        await this.pool.transaction(async (tx) => {
            for (const group of groups) {
                await tx.update(this.generic)
                    .set({
                        bitpos: group.bitpos,
                        type: group.type,
                        description: group.description,
                    })
                    .where(and(
                        eq(this.generic.name, group.name),
                        or(
                            sql`${this.generic.bitpos} IS DISTINCT FROM ${group.bitpos}`,
                            sql`${this.generic.type} IS DISTINCT FROM ${group.type}`,
                            sql`${this.generic.description} IS DISTINCT FROM ${group.description}`,
                        ),
                    ));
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
     * Make the Groups exactly the TAK Server Groups, each named `<prefix><TAK Server Group>`
     */
    async replace(prefix: string, groups: Array<TakGroup>): Promise<void> {
        await this.pool.transaction(async (tx) => {
            for (const group of groups) {
                const values = {
                    name: group.name,
                    bitpos: group.bitpos,
                    type: group.type,
                    description: group.description,
                };

                await tx.insert(this.generic)
                    .values({ display_name: `${prefix}${group.name}`, ...values })
                    .onConflictDoUpdate({
                        target: this.generic.display_name,
                        set: { ...values, updated: sql`Now()` },
                        setWhere: or(
                            sql`${this.generic.name} IS DISTINCT FROM ${group.name}`,
                            sql`${this.generic.bitpos} IS DISTINCT FROM ${group.bitpos}`,
                            sql`${this.generic.type} IS DISTINCT FROM ${group.type}`,
                            sql`${this.generic.description} IS DISTINCT FROM ${group.description}`,
                        ),
                    });
            }

            await tx.delete(this.generic)
                .where(notInArray(this.generic.display_name, groups.map(group => `${prefix}${group.name}`)));
        });
    }
}
