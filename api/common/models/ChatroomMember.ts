import Modeler from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, and, inArray } from 'drizzle-orm';
import { ChatroomMember, Profile } from '../schema.js';
import type { ChatMemberRole } from '../enums.js';

export default class ChatroomMemberModel extends Modeler<typeof ChatroomMember> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, ChatroomMember);
    }

    async forRoom(chatroom: string) {
        return await this.pool.select()
            .from(this.generic)
            .where(eq(this.generic.chatroom, chatroom))
            .orderBy(this.generic.id);
    }

    async forRooms(chatrooms: Array<string>) {
        return await this.pool.select()
            .from(this.generic)
            .where(inArray(this.generic.chatroom, chatrooms))
            .orderBy(this.generic.id);
    }

    async forUser(username: string, chatroom: string) {
        const [member] = await this.pool.select()
            .from(this.generic)
            .where(and(
                eq(this.generic.chatroom, chatroom),
                eq(this.generic.username, username),
            ));

        return member;
    }

    /** Those of the given usernames that are users of this server */
    async usernames(candidates: Array<string>): Promise<Array<string>> {
        const profiles = await this.pool.select({ username: Profile.username })
            .from(Profile)
            .where(inArray(Profile.username, candidates));

        return profiles.map((profile) => profile.username);
    }

    /**
     * Add a Member to a Chatroom
     *
     * @param refresh - Applied to the Member when it is already in the Chatroom, which is otherwise left as it is
     */
    async add(member: {
        chatroom: string;
        uid: string;
        callsign: string;
        username: string | null;
        role: ChatMemberRole;
    }, refresh?: { callsign?: string; role?: ChatMemberRole }): Promise<void> {
        const insert = this.pool.insert(this.generic).values(member);

        if (refresh) {
            await insert.onConflictDoUpdate({
                target: [this.generic.chatroom, this.generic.uid],
                set: refresh,
            });
        } else {
            await insert.onConflictDoNothing();
        }
    }

    /** Change the UID a Member of a Chatroom is known by */
    async setUid(chatroom: string, from: string, to: string): Promise<void> {
        await this.pool.update(this.generic)
            .set({ uid: to })
            .where(and(
                eq(this.generic.chatroom, chatroom),
                eq(this.generic.uid, from),
            ));
    }

    async setMuted(id: number, muted: boolean): Promise<void> {
        await this.pool.update(this.generic)
            .set({ muted })
            .where(eq(this.generic.id, id));
    }

    /** Advance last_read to the time of a Message, never moving it back */
    async setLastRead(id: number, message: string): Promise<void> {
        const at = sql`(SELECT created FROM chat_message WHERE id = ${message})`;

        await this.pool.update(this.generic)
            .set({ last_read: at })
            .where(and(
                eq(this.generic.id, id),
                sql`COALESCE(${this.generic.last_read}, '-infinity') < ${at}`,
            ));
    }

    /** Hide every Message so far from a Member */
    async rejoin(id: number): Promise<void> {
        await this.pool.update(this.generic)
            .set({ joined: sql`Now()`, last_read: sql`Now()` })
            .where(eq(this.generic.id, id));
    }

    async remove(id: number): Promise<void> {
        await this.pool.delete(this.generic)
            .where(eq(this.generic.id, id));
    }

    async removeMany(ids: Array<number>): Promise<void> {
        await this.pool.delete(this.generic)
            .where(inArray(this.generic.id, ids));
    }
}
