import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, and, inArray } from 'drizzle-orm';
import {
    Chatroom, ChatroomMember, ChatMessage, ChatMessageExternal, ChatMessageReceipt, ChatReaction,
} from '../schema.js';
import type { ChatMessageStatus } from '../enums.js';
import type { ChatMessageMetadata } from '../types.js';
import { iso } from './Chatroom.js';

export type ChatMessageViewRow = {
    id: string;
    chatroom: string;
    created: string;
    updated: string;
    sender_uid: string;
    sender_callsign: string;
    body: string;
    reply_to: string | null;
    metadata: ChatMessageMetadata;
    edited: string | null;
    deleted: string | null;
    status: ChatMessageStatus | null;
};

export type ChatMessageQuery = {
    chatroom: string;
    /** ID of the Member the Messages are listed for */
    member: number;
    before?: string;
    since?: string;
    filter?: string;
};

export default class ChatMessageModel extends Modeler<typeof ChatMessage> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, ChatMessage);
    }

    async byId(id: string) {
        const [message] = await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.id, id));

        return message;
    }

    async inRoom(chatroom: string, id: string) {
        const [message] = await this.pool.select()
            .from(this.generic)
            .where(and(eq(this.generic.id, id), eq(this.generic.chatroom, chatroom)));

        return message;
    }

    async isInRoom(chatroom: string, id: string): Promise<boolean> {
        const found = await this.pool.select({ id: this.generic.id })
            .from(this.generic)
            .where(and(eq(this.generic.id, id), eq(this.generic.chatroom, chatroom)));

        return found.length > 0;
    }

    /** Messages as they are shown, newest first - a deleted Message keeps its place without its content */
    async views(ids: Array<string>) {
        return await this.pool.execute<ChatMessageViewRow>(sql`
            SELECT
                message.id,
                message.chatroom,
                ${iso(sql`message.created`)} AS created,
                ${iso(sql`message.updated`)} AS updated,
                message.sender_uid,
                message.sender_callsign,
                CASE WHEN message.deleted IS NULL THEN message.body ELSE '' END AS body,
                message.reply_to,
                CASE WHEN message.deleted IS NULL THEN message.metadata ELSE '{}'::JSONB END AS metadata,
                ${iso(sql`message.edited`)} AS edited,
                ${iso(sql`message.deleted`)} AS deleted,
                message.status
            FROM
                chat_message message
            WHERE
                message.id IN ${ids}
            ORDER BY
                message.created DESC,
                message.id
        `);
    }

    private visible(query: ChatMessageQuery) {
        return sql`
            ${this.generic.chatroom} = ${query.chatroom}
            AND ${this.generic.created} >= (SELECT joined FROM chatroom_member WHERE id = ${query.member})
            AND (${query.before ?? null}::UUID IS NULL OR ${this.generic.created} < (
                SELECT created FROM chat_message WHERE id = ${query.before ?? null}::UUID
            ))
            AND (${query.since ?? null}::TIMESTAMPTZ IS NULL OR ${this.generic.updated} > ${query.since ?? null}::TIMESTAMPTZ)
            AND (${query.filter ?? null}::TEXT IS NULL OR (
                ${this.generic.deleted} IS NULL
                AND ${this.generic.body} ILIKE '%' || ${query.filter ?? null}::TEXT || '%'
            ))
        `;
    }

    async visibleTotal(query: ChatMessageQuery): Promise<number> {
        const total = await this.pool.select({ count: sql<number>`COUNT(*)::INT` })
            .from(this.generic)
            .where(this.visible(query));

        return total[0].count;
    }

    /** IDs of the Messages a Member can see, newest first */
    async visibleIds(query: ChatMessageQuery, limit: number): Promise<Array<string>> {
        const rows = await this.pool.select({ id: this.generic.id })
            .from(this.generic)
            .where(this.visible(query))
            .orderBy(sql`${this.generic.created} DESC`)
            .limit(limit);

        return rows.map((row) => row.id);
    }

    /** Messages of others up to and including the given one that a Member has not acknowledged reading */
    async unread(member: number, chatroom: string, through: string) {
        const at = sql`(SELECT created FROM chat_message WHERE id = ${through})`;

        return await this.pool.execute<{ id: string; sender_uid: string; sender_callsign: string }>(sql`
            SELECT message.id, message.sender_uid, message.sender_callsign
                FROM chat_message message
                    INNER JOIN chatroom_member me
                        ON me.id = ${member}
                WHERE message.chatroom = ${chatroom}
                    AND message.created <= ${at}
                    AND message.created >= me.joined
                    AND message.sender_uid <> me.uid
                    AND NOT EXISTS (
                        SELECT 1
                            FROM chat_message_receipt receipt
                            WHERE receipt.message = message.id
                                AND receipt.uid = me.uid
                                AND receipt.read IS NOT NULL
                    )
        `);
    }

    /** Messages a user sent that another system knows by the given ID */
    async sentByExternal(sent: { system: string; external_id: string; username: string; sender_uid: string }) {
        return await this.pool.execute<{ id: string }>(sql`
            SELECT message.id
                FROM chat_message_external external
                    INNER JOIN chat_message message
                        ON message.id = external.message
                    INNER JOIN chatroom_member member
                        ON member.chatroom = message.chatroom
                WHERE external.system = ${sent.system}
                    AND external.external_id = ${sent.external_id}
                    AND member.username = ${sent.username}
                    AND message.sender_uid = ${sent.sender_uid}
        `);
    }

    /**
     * Store a Message a Member sent, marking the Chatroom as used and the Message as read by its sender
     *
     * @param opts.member - ID of the Member sending the Message
     * @param opts.system - System the Message is delivered to under its own ID
     */
    async create(message: {
        id?: string;
        chatroom: string;
        sender_uid: string;
        sender_callsign: string;
        body: string;
        reply_to: string | null;
        metadata: ChatMessageMetadata;
    }, opts: { member: number; system: string }) {
        return await this.pool.transaction(async (tx) => {
            const messages = await tx.insert(this.generic)
                .values(message)
                .returning();

            await tx.insert(ChatMessageExternal).values({
                message: messages[0].id,
                chatroom: message.chatroom,
                system: opts.system,
                external_id: messages[0].id,
            });

            const at = sql`(SELECT created FROM chat_message WHERE id = ${messages[0].id})`;

            await tx.update(Chatroom).set({ updated: at }).where(eq(Chatroom.id, message.chatroom));

            await tx.update(ChatroomMember)
                .set({ last_read: at, callsign: message.sender_callsign })
                .where(eq(ChatroomMember.id, opts.member));

            return messages[0];
        });
    }

    /**
     * Store a Message received from another system
     *
     * @returns undefined when the Chatroom already holds the Message
     */
    async createExternal(message: {
        chatroom: string;
        sender_uid: string;
        sender_callsign: string;
        body: string;
    }, external: { system: string; external_id: string }) {
        return await this.pool.transaction(async (tx) => {
            // Serialise per Chatroom so two connections receiving the same GeoChat cannot both store it
            await tx.execute(sql`SELECT 1 FROM chatroom WHERE id = ${message.chatroom} FOR UPDATE`);

            const existing = await tx.select({ id: ChatMessageExternal.id })
                .from(ChatMessageExternal)
                .where(and(
                    eq(ChatMessageExternal.chatroom, message.chatroom),
                    eq(ChatMessageExternal.system, external.system),
                    eq(ChatMessageExternal.external_id, external.external_id),
                ));

            if (existing.length) return undefined;

            const messages = await tx.insert(this.generic)
                .values(message)
                .returning();

            await tx.insert(ChatMessageExternal).values({
                message: messages[0].id,
                chatroom: message.chatroom,
                system: external.system,
                external_id: external.external_id,
            });

            const at = sql`(SELECT created FROM chat_message WHERE id = ${messages[0].id})`;

            await tx.update(Chatroom).set({ updated: at }).where(eq(Chatroom.id, message.chatroom));

            await tx.update(ChatroomMember)
                .set({ last_read: at })
                .where(and(eq(ChatroomMember.chatroom, message.chatroom), eq(ChatroomMember.uid, message.sender_uid)));

            return messages[0];
        });
    }

    async setBody(id: string, body: string): Promise<void> {
        await this.pool.update(this.generic)
            .set({ body, edited: sql`Now()`, updated: sql`Now()` })
            .where(eq(this.generic.id, id));
    }

    async setDeleted(id: string): Promise<void> {
        await this.pool.update(this.generic)
            .set({ deleted: sql`Now()`, updated: sql`Now()` })
            .where(eq(this.generic.id, id));
    }

    async touch(id: string): Promise<void> {
        await this.pool.update(this.generic)
            .set({ updated: sql`Now()` })
            .where(eq(this.generic.id, id));
    }

    async setStatus(id: string, status: ChatMessageStatus): Promise<void> {
        await this.pool.update(this.generic)
            .set({ status, updated: sql`Now()` })
            .where(eq(this.generic.id, id));
    }

    async clearStatus(id: string): Promise<void> {
        await this.pool.update(this.generic)
            .set({ status: null })
            .where(eq(this.generic.id, id));
    }

    /** Record the outcome of sending a Message unless a recipient has already acknowledged it */
    async setSendStatus(id: string, status: ChatMessageStatus): Promise<void> {
        await this.pool.update(this.generic)
            .set({ status })
            .where(and(
                eq(this.generic.id, id),
                sql`COALESCE(${this.generic.status}, '') IN ('', 'sent', 'failed')`,
            ));
    }

    /** @returns the number of Messages removed */
    async removeBefore(cutoff: string): Promise<number> {
        const deleted = await this.pool.delete(this.generic)
            .where(sql`
                ${this.generic.created} < ${cutoff}::timestamptz
            `)
            .returning({ deleted: sql<number>`1` });

        return deleted.length;
    }

    /** What a Message is known as by another system */
    async external(message: string, system: string) {
        const [external] = await this.pool.select()
            .from(ChatMessageExternal)
            .where(and(
                eq(ChatMessageExternal.message, message),
                eq(ChatMessageExternal.system, system),
            ));

        return external;
    }

    /** Record that the Member with the given UID received or read Messages */
    async addReceipts(messages: Array<string>, uid: string, column: 'delivered' | 'read'): Promise<void> {
        await this.pool.insert(ChatMessageReceipt)
            .values(messages.map((message) => ({ message, uid, [column]: sql<string>`Now()` })))
            .onConflictDoUpdate({
                target: [ChatMessageReceipt.message, ChatMessageReceipt.uid],
                set: { [column]: sql`Now()` },
            });
    }

    async reactions(messages: Array<string>) {
        return await this.pool.select()
            .from(ChatReaction)
            .where(inArray(ChatReaction.message, messages))
            .orderBy(ChatReaction.created);
    }

    async addReaction(message: string, uid: string, emoji: string): Promise<void> {
        await this.pool.insert(ChatReaction)
            .values({ message, uid, emoji })
            .onConflictDoNothing();
    }

    async removeReaction(message: string, uid: string, emoji: string): Promise<void> {
        await this.pool.delete(ChatReaction).where(and(
            eq(ChatReaction.message, message),
            eq(ChatReaction.uid, uid),
            eq(ChatReaction.emoji, emoji),
        ));
    }

    async clearReactions(message: string): Promise<void> {
        await this.pool.delete(ChatReaction).where(eq(ChatReaction.message, message));
    }
}
