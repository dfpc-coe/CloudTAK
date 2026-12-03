import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, and } from 'drizzle-orm';
import { Chatroom, ChatroomExternal, ChatroomMember } from '../schema.js';
import type { ChatroomType, ChatMemberRole } from '../enums.js';
import type { ChatroomExternalMetadata } from '../types.js';

export type ChatroomViewRow = {
    id: string;
    type: ChatroomType;
    name: string;
    created: string;
    updated: string;
    role: ChatMemberRole;
    muted: boolean;
    last_read: string | null;
    unread: number;
    visible: number;
};

/** ISO 8601 text straight from Postgres - timestamps parsed by the driver take on the offset of the host */
export function iso(column: unknown) {
    return sql<string>`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

export default class ChatroomModel extends Modeler<typeof Chatroom> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Chatroom);
    }

    async byId(id: string) {
        const [room] = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.id, id));

        return room;
    }

    async byKey(key: string) {
        const [room] = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.key, key));

        return room;
    }

    /** @returns the Chatroom that was keyed by `from`, or undefined when there was none */
    async rekey(from: string, to: string) {
        const [room] = await this.pool.update(this.generic)
            .set({ key: to })
            .where(eq(this.generic.key, from))
            .returning();

        return room;
    }

    /** The Chatroom with the given key, created when it does not exist */
    async ensure(room: { type: ChatroomType; key: string; name?: string }) {
        const [ensured] = await this.pool.insert(this.generic)
            .values(room)
            .onConflictDoUpdate({ target: this.generic.key, set: { key: room.key } })
            .returning();

        return ensured;
    }

    async create(room: { type: ChatroomType; name: string }) {
        const [created] = await this.pool.insert(this.generic)
            .values(room)
            .returning();

        return created;
    }

    /**
     * Create a Chatroom for an ID of another system
     *
     * @returns undefined when the ID already belongs to a Chatroom
     */
    async claim(room: { type: ChatroomType; name: string }, external: {
        system: string;
        external_id: string;
        metadata: ChatroomExternalMetadata;
    }) {
        return await this.pool.transaction(async (tx) => {
            const rooms = await tx.insert(this.generic)
                .values(room)
                .returning();

            const claimed = await tx.insert(ChatroomExternal)
                .values({ chatroom: rooms[0].id, ...external })
                .onConflictDoNothing()
                .returning();

            if (!claimed.length) {
                await tx.delete(this.generic).where(eq(this.generic.id, rooms[0].id));
                return undefined;
            }

            return rooms[0];
        });
    }

    async rename(id: string, name: string): Promise<void> {
        await this.pool.update(this.generic)
            .set({ name })
            .where(eq(this.generic.id, id));
    }

    async remove(id: string): Promise<void> {
        await this.pool.delete(this.generic)
            .where(eq(this.generic.id, id));
    }

    /** Remove Direct Chatrooms that hold no Messages and were not used since the cutoff */
    async removeEmptyDirect(cutoff: string): Promise<void> {
        await this.pool.delete(this.generic)
            .where(sql`
                chatroom.type = 'direct'
                AND chatroom.updated < ${cutoff}::timestamptz
                AND NOT EXISTS (
                    SELECT 1
                        FROM chat_message
                        WHERE chat_message.chatroom = chatroom.id
                )
            `);
    }

    /**
     * Chatrooms a user is a Member of with their own state in each, most recently used first
     *
     * @param id - Only this Chatroom
     */
    async views(username: string, id?: string) {
        return await this.pool.execute<ChatroomViewRow>(sql`
            SELECT
                room.id,
                room.type,
                room.name,
                ${iso(sql`room.created`)} AS created,
                ${iso(sql`room.updated`)} AS updated,
                me.role,
                me.muted,
                ${iso(sql`me.last_read`)} AS last_read,
                (
                    SELECT COUNT(*)
                        FROM chat_message message
                        WHERE message.chatroom = room.id
                            AND message.created >= me.joined
                            AND message.created > COALESCE(me.last_read, me.joined)
                            AND message.sender_uid <> me.uid
                            AND message.deleted IS NULL
                )::INT AS unread,
                (
                    SELECT COUNT(*)
                        FROM chat_message message
                        WHERE message.chatroom = room.id
                            AND message.created >= me.joined
                )::INT AS visible
            FROM
                chatroom_member me
                    INNER JOIN chatroom room
                        ON room.id = me.chatroom
            WHERE
                me.username = ${username}
                AND (${id ?? null}::UUID IS NULL OR room.id = ${id ?? null}::UUID)
            ORDER BY
                room.updated DESC
        `);
    }

    /** What a Chatroom is known as by another system */
    async external(chatroom: string, system: string) {
        const [external] = await this.pool.select()
            .from(ChatroomExternal)
            .where(and(
                eq(ChatroomExternal.chatroom, chatroom),
                eq(ChatroomExternal.system, system),
            ));

        return external;
    }

    async externalById(system: string, external_id: string) {
        const [external] = await this.pool.select()
            .from(ChatroomExternal)
            .where(and(
                eq(ChatroomExternal.system, system),
                eq(ChatroomExternal.external_id, external_id),
            ));

        return external;
    }

    /** The Chatroom behind an ID of another system and the role a Member has in it */
    async externalRole(system: string, external_id: string, uid: string) {
        const [row] = await this.pool.select({ chatroom: ChatroomExternal.chatroom, role: ChatroomMember.role })
            .from(ChatroomExternal)
            .innerJoin(ChatroomMember, eq(ChatroomMember.chatroom, ChatroomExternal.chatroom))
            .where(and(
                eq(ChatroomExternal.system, system),
                eq(ChatroomExternal.external_id, external_id),
                eq(ChatroomMember.uid, uid),
            ));

        return row;
    }

    async addExternal(external: {
        chatroom: string;
        system: string;
        external_id: string;
        metadata: ChatroomExternalMetadata;
    }): Promise<void> {
        await this.pool.insert(ChatroomExternal).values(external);
    }

    async setExternalMetadata(id: number, metadata: ChatroomExternalMetadata): Promise<void> {
        await this.pool.update(ChatroomExternal)
            .set({ metadata })
            .where(eq(ChatroomExternal.id, id));
    }
}
