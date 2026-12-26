import Err from '@openaddresses/batch-error';
import { randomUUID } from 'node:crypto';
import type { InferSelectModel } from 'drizzle-orm';
import type CoT from '@tak-ps/node-cot';
import type { HubConfig } from './import.js';
import { profileUid, profileCallsign } from './takserver.js';
import type { Chatroom, ChatroomMember, ChatMessage } from '../schema.js';
import { ChatroomType, ChatMemberRole, ChatMessageStatus } from '../enums.js';
import type { ChatMember, ChatMessageMetadata, ChatroomExternalMetadata } from '../types.js';
import * as TAK from '../chat/tak.js';
import { sendPush, PagingPriority } from '../paging.js';
import type { GeoChatFeature } from '../chat/tak.js';

const UidPrefix = profileUid('');

const PUSH_BODY_LIMIT = 180;

const StatusRank: Record<ChatMessageStatus, number> = {
    [ChatMessageStatus.SENT]: 1,
    [ChatMessageStatus.PENDING]: 2,
    [ChatMessageStatus.FAILED]: 3,
    [ChatMessageStatus.DELIVERED]: 4,
    [ChatMessageStatus.READ]: 5,
};

export type Room = InferSelectModel<typeof Chatroom>;
export type Member = InferSelectModel<typeof ChatroomMember>;
export type Message = InferSelectModel<typeof ChatMessage>;

export type RoomView = {
    id: string;
    type: ChatroomType;
    name: string;
    created: string;
    updated: string;
    role: ChatMemberRole;
    muted: boolean;
    unread: number;
    last_read: string | null;
    members: Array<{ uid: string; callsign: string; role: ChatMemberRole; local: boolean }>;
};

export type MessageView = {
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
    reactions: Array<{ emoji: string; uids: Array<string> }>;
};

export type SendInput = {
    id?: string;
    body: string;
    reply_to?: string;
    metadata?: ChatMessageMetadata;
};

function directKey(a: string, b: string): string {
    return `direct:${[a, b].sort().join('|')}`;
}

function broadcastKey(username: string): string {
    return `broadcast:${username}`;
}

/**
 * Chatrooms, their Members & Messages
 *
 * CloudTAK is the system of record. Members that are users of this server are reached
 * over their WebSocket sessions, every other Member through GeoChat on the TAK Server
 */
export default class ChatControl {
    config: HubConfig;

    constructor(config: HubConfig) {
        this.config = config;
    }

    async identity(username: string): Promise<ChatMember & { username: string }> {
        return {
            username,
            uid: profileUid(username),
            callsign: await profileCallsign(this.config, username),
        };
    }

    /** Usernames of the given UIDs that belong to users of this server */
    async locals(uids: Array<string>): Promise<Map<string, string>> {
        const candidates = uids
            .filter((uid) => uid.startsWith(UidPrefix))
            .map((uid) => uid.slice(UidPrefix.length));

        if (!candidates.length) return new Map();

        const usernames = await this.config.models.ChatroomMember.usernames(candidates);

        return new Map(usernames.map((username) => [profileUid(username), username]));
    }

    async members(chatroom: string): Promise<Array<Member>> {
        return await this.config.models.ChatroomMember.forRoom(chatroom);
    }

    async member(username: string, chatroom: string): Promise<Member> {
        const member = await this.config.models.ChatroomMember.forUser(username, chatroom);
        if (!member) throw new Err(404, null, 'Chatroom Not Found');

        return member;
    }

    async room(id: string): Promise<Room> {
        const room = await this.config.models.Chatroom.byId(id);
        if (!room) throw new Err(404, null, 'Chatroom Not Found');
        return room;
    }

    async external(chatroom: string): Promise<{ id: string; metadata: ChatroomExternalMetadata } | undefined> {
        const external = await this.config.models.Chatroom.external(chatroom, TAK.TAKSystem);

        return external ? { id: external.external_id, metadata: external.metadata } : undefined;
    }

    /**
     * Add Members to a Chatroom, refreshing the callsign of those already in it
     */
    async join(
        chatroom: string,
        members: Array<ChatMember & { role?: ChatMemberRole }>,
    ): Promise<void> {
        if (!members.length) return;

        const locals = await this.locals(members.map((member) => member.uid));

        for (const member of members) {
            const named = !!member.callsign && member.callsign !== member.uid;

            await this.config.models.ChatroomMember.add({
                chatroom,
                uid: member.uid,
                callsign: member.callsign || member.uid,
                username: locals.get(member.uid) ?? null,
                role: member.role ?? ChatMemberRole.MEMBER,
            }, named || member.role ? {
                ...(named ? { callsign: member.callsign } : {}),
                ...(member.role ? { role: member.role } : {}),
            } : undefined);
        }
    }

    /**
     * The 1:1 Chatroom between a user and anyone else, created on first use
     *
     * A Chatroom that predates UID keyed Chatrooms is keyed by callsign
     * and is adopted by the first use that reveals the UID behind it
     */
    async direct(me: ChatMember, peer: ChatMember): Promise<Room> {
        if (me.uid === peer.uid) throw new Err(400, null, 'A Direct Chatroom needs another Member');

        const key = directKey(me.uid, peer.uid);
        let room: Room | undefined = await this.config.models.Chatroom.byKey(key);

        if (!room && peer.callsign && peer.callsign !== peer.uid) {
            room = await this.config.models.Chatroom.rekey(directKey(me.uid, peer.callsign), key);

            if (room) await this.config.models.ChatroomMember.setUid(room.id, peer.callsign, peer.uid);
        }

        if (!room) room = await this.config.models.Chatroom.ensure({ type: ChatroomType.DIRECT, key });

        await this.join(room.id, [me, peer]);

        return room;
    }

    /**
     * A user's own view of `All Chat Rooms` - who a broadcast reaches is decided by the
     * TAK Server Channels of its sender so the room is never shared between users
     */
    async broadcast(me: ChatMember & { username: string }): Promise<Room> {
        const key = broadcastKey(me.username);

        const room = await this.config.models.Chatroom.ensure({
            type: ChatroomType.BROADCAST,
            name: TAK.BroadcastChatroom,
            key,
        });

        await this.join(room.id, [me]);

        return room;
    }

    /**
     * Create a Group owned by a user of this server
     */
    async group(username: string, input: { name: string; members: Array<ChatMember> }): Promise<RoomView> {
        const me = await this.identity(username);

        const room = await this.config.models.Chatroom.create({ type: ChatroomType.GROUP, name: input.name });

        await this.config.models.Chatroom.addExternal({
            chatroom: room.id,
            system: TAK.TAKSystem,
            external_id: room.id,
            metadata: { parent: 'UserGroups' },
        });

        await this.join(room.id, [
            { ...me, role: ChatMemberRole.OWNER },
            ...input.members.filter((member) => member.uid !== me.uid),
        ]);

        await this.notifyRoom(room.id);

        return await this.view(username, room.id);
    }

    async views(username: string, id?: string): Promise<Array<RoomView>> {
        const rows = await this.config.models.Chatroom.views(username, id);

        if (!rows.length) return [];

        const members = await this.config.models.ChatroomMember.forRooms(rows.map((row) => row.id));

        const uid = profileUid(username);

        return rows
            // A Direct Chatroom the user cleared stays out of the way until it is used again
            .filter((row) => id || row.type !== ChatroomType.DIRECT || row.visible > 0 || row.last_read === null)
            .map((row) => {
                const roster = members.filter((member) => member.chatroom === row.id);
                const peer = roster.find((member) => member.uid !== uid);

                return {
                    id: row.id,
                    type: row.type,
                    name: row.type === ChatroomType.DIRECT ? (peer?.callsign ?? row.name) : row.name,
                    created: row.created,
                    updated: row.updated,
                    role: row.role,
                    muted: row.muted,
                    unread: row.unread,
                    last_read: row.last_read,
                    members: roster.map((member) => ({
                        uid: member.uid,
                        callsign: member.callsign,
                        role: member.role,
                        local: member.username !== null,
                    })),
                };
            });
    }

    async list(username: string): Promise<Array<RoomView>> {
        await this.broadcast(await this.identity(username));
        return await this.views(username);
    }

    async view(username: string, id: string): Promise<RoomView> {
        const views = await this.views(username, id);
        if (!views.length) throw new Err(404, null, 'Chatroom Not Found');
        return views[0];
    }

    async update(
        username: string,
        id: string,
        input: { name?: string; muted?: boolean; last_read?: string },
    ): Promise<RoomView> {
        const member = await this.member(username, id);
        const room = await this.room(id);

        if (input.name !== undefined) {
            if (room.type !== ChatroomType.GROUP || member.role !== ChatMemberRole.OWNER) {
                throw new Err(403, null, 'Only the owner of a Group can rename it');
            }

            await this.config.models.Chatroom.rename(id, input.name);
        }

        if (input.muted !== undefined) {
            await this.config.models.ChatroomMember.setMuted(member.id, input.muted);
        }

        if (input.last_read !== undefined) await this.read(member, room, input.last_read);

        if (input.name !== undefined) await this.notifyRoom(id);

        return await this.view(username, id);
    }

    /**
     * Record the newest Message a Member has seen and tell the senders of what that covers
     */
    private async read(member: Member, room: Room, message: string): Promise<void> {
        if (!await this.config.models.ChatMessage.isInRoom(room.id, message)) {
            throw new Err(404, null, 'Message Not Found in Chatroom');
        }

        await this.config.models.ChatroomMember.setLastRead(member.id, message);

        const unread = await this.config.models.ChatMessage.unread(member.id, room.id, message);

        if (!unread.length) return;

        await this.config.models.ChatMessage.addReceipts(unread.map((row) => row.id), member.uid, 'read');

        // Receipts are only exchanged for 1:1 chats, matching ATAK
        if (room.type !== ChatroomType.DIRECT || !member.username) return;

        const locals = await this.locals(unread.map((row) => row.sender_uid));
        const me = { uid: member.uid, callsign: member.callsign };
        const receipts: Array<CoT> = [];

        for (const row of unread) {
            await this.status(row.id, ChatMessageStatus.READ);

            if (locals.has(row.sender_uid)) continue;

            const external = await this.config.models.ChatMessage.external(row.id, TAK.TAKSystem);

            receipts.push(TAK.directReceipt(
                me,
                { uid: row.sender_uid, callsign: row.sender_callsign },
                'read',
                external ? external.external_id : row.id,
            ));
        }

        if (receipts.length) {
            await this.config.hub.submitCots({ connection: member.username, ifPooled: true, cots: receipts });
        }
    }

    /**
     * Replace the Members of a Group - only its owner can
     */
    async roster(username: string, id: string, members: Array<ChatMember>): Promise<RoomView> {
        const me = await this.member(username, id);
        const room = await this.room(id);

        if (room.type !== ChatroomType.GROUP || me.role !== ChatMemberRole.OWNER) {
            throw new Err(403, null, 'Only the owner of a Group can change its Members');
        }

        const before = await this.members(id);
        const keep = new Set([me.uid, ...members.map((member) => member.uid)]);
        const removed = before.filter((member) => !keep.has(member.uid));

        if (removed.length) {
            await this.config.models.ChatroomMember.removeMany(removed.map((member) => member.id));
        }

        await this.join(id, members.filter((member) => member.uid !== me.uid));

        for (const member of removed) {
            if (member.username) this.notify(member.username, { type: 'chatroom:delete', data: { id } });
        }

        await this.notifyRoom(id);

        // The owner's GeoChat carries the membership that TAK clients replace theirs with
        await this.announce(me, room, [...before, ...await this.members(id)]);

        return await this.view(username, id);
    }

    /**
     * Leave a Chatroom. The owner of a Group deletes it for everyone, a Direct
     * or Broadcast Chatroom is cleared for the user and returns with its next Message
     */
    async leave(username: string, id: string): Promise<void> {
        const me = await this.member(username, id);
        const room = await this.room(id);

        if (room.type !== ChatroomType.GROUP) {
            await this.config.models.ChatroomMember.rejoin(me.id);

            this.notify(username, { type: 'chatroom:delete', data: { id } });
            return;
        }

        const members = await this.members(id);

        if (me.role === ChatMemberRole.OWNER) {
            const external = await this.external(id);

            if (external && members.some((member) => !member.username)) {
                try {
                    await this.config.hub.submitCots({
                        connection: username,
                        ifPooled: true,
                        cots: [TAK.groupDelete(me, { id: external.id, name: room.name }, members, external.metadata, randomUUID())],
                    });
                } catch (err) {
                    console.error(`Error: Failed to announce deletion of Chatroom ${id}:`, err);
                }
            }

            await this.config.models.Chatroom.remove(id);

            for (const member of members) {
                if (member.username) this.notify(member.username, { type: 'chatroom:delete', data: { id } });
            }

            return;
        }

        await this.config.models.ChatroomMember.remove(me.id);

        this.notify(username, { type: 'chatroom:delete', data: { id } });
        await this.notifyRoom(id);
    }

    async messageViews(ids: Array<string>): Promise<Array<MessageView>> {
        if (!ids.length) return [];

        const rows = await this.config.models.ChatMessage.views(ids);
        const reactions = await this.config.models.ChatMessage.reactions(ids);

        return rows.map((row) => {
            const grouped = new Map<string, Array<string>>();

            for (const reaction of reactions) {
                if (reaction.message !== row.id) continue;
                grouped.set(reaction.emoji, [...(grouped.get(reaction.emoji) ?? []), reaction.uid]);
            }

            return {
                ...row,
                reactions: [...grouped.entries()].map(([emoji, uids]) => ({ emoji, uids })),
            };
        });
    }

    async messageView(id: string): Promise<MessageView> {
        const views = await this.messageViews([id]);
        if (!views.length) throw new Err(404, null, 'Message Not Found');
        return views[0];
    }

    /**
     * Messages of a Chatroom the user can see, newest first
     *
     * @param opts.before - Only Messages created before this Message
     * @param opts.since  - Only Messages changed after this time, for incremental sync
     */
    async messages(
        username: string,
        id: string,
        opts: { limit: number; before?: string; since?: string; filter?: string },
    ): Promise<{ total: number; items: Array<MessageView> }> {
        const me = await this.member(username, id);

        const query = { chatroom: id, member: me.id, before: opts.before, since: opts.since, filter: opts.filter };

        const total = await this.config.models.ChatMessage.visibleTotal(query);
        const rows = await this.config.models.ChatMessage.visibleIds(query, opts.limit);

        return { total, items: await this.messageViews(rows) };
    }

    /**
     * Store a Message once and deliver it to every Member
     */
    async send(username: string, id: string, input: SendInput): Promise<MessageView> {
        const me = await this.member(username, id);
        const room = await this.room(id);

        if (input.id) {
            const existing = await this.config.models.ChatMessage.byId(input.id);

            if (existing) {
                if (existing.chatroom !== id || existing.sender_uid !== me.uid) {
                    throw new Err(400, null, 'Message ID is already in use');
                }

                // A retry of a Message that did not reach the TAK Server
                if (existing.status === ChatMessageStatus.FAILED) {
                    await this.config.models.ChatMessage.clearStatus(input.id);

                    return await this.deliver(me, room, existing);
                }

                return await this.messageView(input.id);
            }
        }

        if (input.reply_to) {
            if (!await this.config.models.ChatMessage.isInRoom(id, input.reply_to)) {
                throw new Err(400, null, 'Message being replied to is not in this Chatroom');
            }
        }

        const callsign = await profileCallsign(this.config, username);

        const stored = await this.config.models.ChatMessage.create({
            ...(input.id ? { id: input.id } : {}),
            chatroom: id,
            sender_uid: me.uid,
            sender_callsign: callsign,
            body: input.body,
            reply_to: input.reply_to ?? null,
            metadata: input.metadata ?? {},
        }, { member: me.id, system: TAK.TAKSystem });

        return await this.deliver({ ...me, callsign }, room, stored);
    }

    /**
     * What TAK clients are shown for a Message - anything GeoChat cannot express becomes plain text
     */
    private async plain(message: Message): Promise<string> {
        if (!message.reply_to) return message.body;

        const parent = await this.config.models.ChatMessage.byId(message.reply_to);
        if (!parent || parent.deleted) return message.body;

        const quote = parent.body.length > 80 ? `${parent.body.slice(0, 77)}...` : parent.body;

        return `> ${parent.sender_callsign}: ${quote.replace(/\s+/g, ' ')}\n${message.body}`;
    }

    private async geochat(me: Member, room: Room, members: Array<Member>, message: Message): Promise<CoT | undefined> {
        const from = { uid: me.uid, callsign: me.callsign };
        const body = await this.plain(message);

        if (room.type === ChatroomType.BROADCAST) return TAK.broadcastChat(from, body, message.id);

        const externals = members.filter((member) => !member.username);
        if (!externals.length) return undefined;

        if (room.type === ChatroomType.DIRECT) {
            return TAK.directChat(from, { uid: externals[0].uid, callsign: externals[0].callsign }, body, message.id);
        }

        const external = await this.external(room.id);
        if (!external) return undefined;

        return TAK.groupChat(from, { id: external.id, name: room.name }, members, external.metadata, body, message.id, {
            owner: me.role === ChatMemberRole.OWNER,
        });
    }

    private async deliver(me: Member, room: Room, message: Message): Promise<MessageView> {
        const members = await this.members(room.id);

        let status = ChatMessageStatus.SENT;

        try {
            const cot = await this.geochat(me, room, members, message);

            if (cot && me.username) {
                const location = message.metadata.location;
                if (location && (location[0] !== 0 || location[1] !== 0)) cot.position([location[0], location[1]]);

                await this.config.hub.submitCots({
                    connection: me.username,
                    cots: [cot],
                    ensureProfile: true,
                    confirm: true,
                });
            }
        } catch (err) {
            console.error(`Error: Failed to send Message ${message.id} to the TAK Server:`, err);
            status = ChatMessageStatus.FAILED;
        }

        await this.config.models.ChatMessage.setSendStatus(message.id, status);

        const view = await this.messageView(message.id);

        // A Message that did not reach the TAK Server is only shown to its sender, who can retry it
        const audience = status === ChatMessageStatus.FAILED && members.some((member) => !member.username)
            ? members.filter((member) => member.id === me.id)
            : members;

        await this.notifyMessage(room, audience, view, 'chatroom:message');

        if (me.username) this.notifyLegacyReceipt(me.username, room, members, view);

        return view;
    }

    /** Tell TAK clients the membership of a Group its owner changed */
    private async announce(me: Member, room: Room, audience: Array<Member>): Promise<void> {
        if (!me.username || !audience.some((member) => !member.username)) return;

        const external = await this.external(room.id);
        if (!external) return;

        const members = await this.members(room.id);
        const dests = new Map(audience.map((member) => [member.uid, member]));

        try {
            const cot = TAK.groupChat(
                me,
                { id: external.id, name: room.name },
                members,
                external.metadata,
                `${me.callsign} updated the members of ${room.name}`,
                randomUUID(),
                { owner: true },
            );

            // Members that were removed are told as well, they are no longer in the hierarchy
            for (const member of dests.values()) {
                if (member.uid !== me.uid && !members.some((m) => m.uid === member.uid)) cot.addDest({ uid: member.uid });
            }

            await this.config.hub.submitCots({ connection: me.username, ifPooled: true, cots: [cot] });
        } catch (err) {
            console.error(`Error: Failed to announce Members of Chatroom ${room.id}:`, err);
        }
    }

    private async own(username: string, id: string, message: string): Promise<{ me: Member; room: Room; row: Message }> {
        const me = await this.member(username, id);
        const room = await this.room(id);

        const row = await this.config.models.ChatMessage.inRoom(id, message);

        if (!row || new Date(row.created) < new Date(me.joined)) throw new Err(404, null, 'Message Not Found');

        return { me, room, row };
    }

    async edit(username: string, id: string, message: string, body: string): Promise<MessageView> {
        const { me, room, row } = await this.own(username, id, message);

        if (row.sender_uid !== me.uid) throw new Err(403, null, 'Only the sender can edit a Message');
        if (row.deleted) throw new Err(400, null, 'Message has been deleted');

        await this.config.models.ChatMessage.setBody(message, body);

        return await this.changed(room, message);
    }

    async remove(username: string, id: string, message: string): Promise<MessageView> {
        const { me, room, row } = await this.own(username, id, message);

        if (row.sender_uid !== me.uid) throw new Err(403, null, 'Only the sender can delete a Message');

        await this.config.models.ChatMessage.setDeleted(message);
        await this.config.models.ChatMessage.clearReactions(message);

        return await this.changed(room, message);
    }

    async react(username: string, id: string, message: string, emoji: string, on: boolean): Promise<MessageView> {
        const { me, room, row } = await this.own(username, id, message);

        if (row.deleted) throw new Err(400, null, 'Message has been deleted');

        if (on) {
            await this.config.models.ChatMessage.addReaction(message, me.uid, emoji);
        } else {
            await this.config.models.ChatMessage.removeReaction(message, me.uid, emoji);
        }

        await this.config.models.ChatMessage.touch(message);

        return await this.changed(room, message);
    }

    private async changed(room: Room, message: string): Promise<MessageView> {
        const view = await this.messageView(message);
        await this.notifyMessage(room, await this.members(room.id), view, 'chatroom:message:update');
        return view;
    }

    /** Move the delivery status of a Message forward, never back */
    private async status(message: string, status: ChatMessageStatus): Promise<boolean> {
        const row = await this.config.models.ChatMessage.byId(message);
        if (!row) return false;

        if (StatusRank[status] <= (row.status ? StatusRank[row.status] : 0)) return false;

        await this.config.models.ChatMessage.setStatus(message, status);

        const room = await this.room(row.chatroom);
        const view = await this.changed(room, message);

        const sender = (await this.locals([view.sender_uid])).get(view.sender_uid);
        if (sender) this.notifyLegacyReceipt(sender, room, await this.members(room.id), view);

        return true;
    }

    notify(username: string, payload: { type: string; data: unknown }): void {
        this.config.hub.wsNotify(username, { ...payload, connection: username }).catch((err) => {
            console.error(`Error: Failed to notify ${username} of ${payload.type}:`, err);
        });
    }

    private async notifyMessage(
        room: Room,
        members: Array<Member>,
        message: MessageView,
        type: 'chatroom:message' | 'chatroom:message:update',
    ): Promise<void> {
        const sender = members.find((member) => member.uid === message.sender_uid);

        for (const member of members) {
            if (!member.username) continue;

            // Delivery status is only of interest to whoever sent the Message
            const own = member.uid === message.sender_uid;

            this.notify(member.username, {
                type,
                data: {
                    message: own ? message : { ...message, status: null },
                    chatroom: {
                        id: room.id,
                        type: room.type,
                        name: room.type === ChatroomType.DIRECT
                            ? (members.find((m) => m.uid !== member.uid)?.callsign ?? sender?.callsign ?? room.name)
                            : room.name,
                        muted: member.muted,
                    },
                },
            });

            if (type === 'chatroom:message' && !own) {
                this.notify(member.username, {
                    type: 'chat',
                    data: {
                        chatroom: this.legacyName(room, members, member.uid),
                        messageId: message.id,
                        from: { uid: message.sender_uid, callsign: message.sender_callsign },
                        message: message.body,
                        time: message.created,
                    },
                });
            }
        }

        if (type === 'chatroom:message') {
            this.pushMessage(room, members, message).catch((err) => {
                console.error(`Error: Failed to push Message ${message.id}:`, err);
            });
        }
    }

    /** Push a new Message to the devices of the local Members it was not sent by */
    private async pushMessage(room: Room, members: Array<Member>, message: MessageView): Promise<void> {
        const usernames = members
            .filter((member) => member.uid !== message.sender_uid && !member.muted)
            .map((member) => member.username)
            .filter((username): username is string => !!username);

        if (!usernames.length) return;

        const text = message.body.length > PUSH_BODY_LIMIT
            ? `${message.body.slice(0, PUSH_BODY_LIMIT - 1)}…`
            : message.body;

        const direct = room.type === ChatroomType.DIRECT;

        await Promise.all(usernames
            .map((username) => sendPush(this.config, username, {
                title: direct ? message.sender_callsign : room.name,
                body: direct ? text : `${message.sender_callsign}: ${text}`,
                url: `/menu/chats/${room.id}`,
                priority: PagingPriority.ROUTINE,
                thread: room.id,
            })));
    }

    /** The name CloudTAK <= 14.0 clients know a Chatroom by */
    private legacyName(room: Room, members: Array<Member>, uid: string): string {
        if (room.type !== ChatroomType.DIRECT) return room.name;
        return members.find((member) => member.uid !== uid)?.callsign ?? room.name;
    }

    /** Delivery status in the form CloudTAK <= 14.0 clients apply to a Message they sent */
    private notifyLegacyReceipt(username: string, room: Room, members: Array<Member>, message: MessageView): void {
        if (!message.status) return;

        this.notify(username, {
            type: 'chat:receipt',
            data: {
                messageId: message.id,
                status: message.status,
                chatroom: this.legacyName(room, members, message.sender_uid),
                created: message.created,
            },
        });
    }

    /** Push the current state of a Chatroom to every Member that is a user of this server */
    async notifyRoom(id: string): Promise<void> {
        for (const member of await this.members(id)) {
            if (!member.username) continue;

            try {
                this.notify(member.username, { type: 'chatroom', data: await this.view(member.username, id) });
            } catch (err) {
                console.error(`Error: Failed to notify ${member.username} of Chatroom ${id}:`, err);
            }
        }
    }

    /**
     * A Chat Receipt (b-t-f-d/r/p/s) received from the TAK Server for a Message a user sent
     */
    async receiptTAK(username: string, feat: GeoChatFeature, status: ChatMessageStatus, source?: string): Promise<void> {
        const messageId = feat.properties.chat?.messageId;
        if (!messageId) return;

        const me = profileUid(username);
        const sender = TAK.chatSender(feat, source);

        const rows = await this.config.models.ChatMessage.sentByExternal({
            system: TAK.TAKSystem,
            external_id: messageId,
            username,
            sender_uid: me,
        });

        for (const row of rows) {
            if (sender.uid && (status === ChatMessageStatus.DELIVERED || status === ChatMessageStatus.READ)) {
                const column = status === ChatMessageStatus.READ ? 'read' : 'delivered';

                await this.config.models.ChatMessage.addReceipts([row.id], sender.uid, column);
            }

            await this.status(row.id, status);
        }
    }

    /**
     * A GeoChat received from the TAK Server on the connection of a user
     *
     * The same GeoChat arrives once per Member that is online - it is stored by whichever comes first
     */
    async ingestTAK(username: string, feat: GeoChatFeature, source?: string): Promise<MessageView | undefined> {
        const chat = feat.properties.chat;
        if (!chat) return undefined;

        const me = await this.identity(username);
        const sender = TAK.chatSender(feat, source);
        if (!sender.uid) return undefined;

        const own = sender.uid === me.uid;
        const messageId = TAK.chatMessageId(feat);
        const target = TAK.chatRoom(chat, sender, me.uid);

        if (chat.deleteChild) {
            if (!own) await this.deletedTAK(sender, chat.deleteChild);
            return undefined;
        }

        let room: Room;

        if (target.type === 'broadcast') {
            room = await this.broadcast(me);
        } else if (target.type === 'direct') {
            room = await this.direct(me, target.peer);
        } else {
            const joined = await this.groupTAK(me, sender, target, chat);
            if (!joined) return undefined;
            room = joined;
        }

        const body = (feat.properties.remarks || '').trim();

        // TAK Aware announces a change of Members with an empty Message
        if (!body) return undefined;

        const message = await this.store(room, sender, messageId, body);
        if (!message) return undefined;

        const members = await this.members(room.id);
        const view = await this.messageView(message.id);

        await this.notifyMessage(room, members, view, 'chatroom:message');

        if (room.type === ChatroomType.DIRECT && !own) {
            this.config.hub.submitCots({
                connection: username,
                ifPooled: true,
                cots: [TAK.directReceipt(me, sender, 'delivered', messageId)],
            }).catch((err) => {
                console.error(`Error: Failed to send Delivered Receipt for ${messageId}:`, err);
            });
        }

        return view;
    }

    /** Store a Message received from TAK unless another connection already did */
    private async store(room: Room, sender: ChatMember, external: string, body: string): Promise<Message | undefined> {
        return await this.config.models.ChatMessage.createExternal({
            chatroom: room.id,
            sender_uid: sender.uid,
            sender_callsign: sender.callsign,
            body,
        }, { system: TAK.TAKSystem, external_id: external });
    }

    /**
     * The Chatroom of a Group GeoChat, created from the first Message that names it
     */
    private async groupTAK(
        me: ChatMember,
        sender: ChatMember,
        target: { id: string; name: string; parent?: string },
        chat: TAK.GeoChat,
    ): Promise<Room | undefined> {
        const { members, listed } = TAK.chatMembers(chat, sender);
        const owner = listed && chat.groupOwner === 'true';

        const external = await this.config.models.Chatroom.externalById(TAK.TAKSystem, target.id);

        if (!external) {
            const room = await this.config.models.Chatroom.claim({ type: ChatroomType.GROUP, name: target.name }, {
                system: TAK.TAKSystem,
                external_id: target.id,
                metadata: { parent: target.parent, hierarchy: chat.hierarchy },
            });

            if (!room) return await this.groupTAK(me, sender, target, chat);

            await this.join(room.id, [
                ...members.filter((member) => member.uid !== sender.uid && member.uid !== me.uid),
                { ...sender, role: chat.groupOwner === 'true' ? ChatMemberRole.OWNER : ChatMemberRole.MEMBER },
                ...(sender.uid === me.uid ? [] : [me]),
            ]);

            await this.notifyRoom(room.id);

            return room;
        }

        const room = await this.room(external.chatroom);
        const before = await this.members(room.id);
        const known = before.find((member) => member.uid === sender.uid);

        // A Group owned by a user of this server takes its membership from them alone
        if (before.some((member) => member.role === ChatMemberRole.OWNER && member.username)) {
            return known ? room : undefined;
        }

        // The owner replaces the membership, anyone else can only add to it - matching ATAK
        const trusted = owner && known?.role === ChatMemberRole.OWNER;
        const keep = new Set([me.uid, sender.uid, ...members.map((member) => member.uid)]);
        const removed = trusted ? before.filter((member) => !keep.has(member.uid)) : [];
        const added = [me, ...members].filter((member) => !before.some((m) => m.uid === member.uid));
        const renamed = trusted && target.name !== room.name;

        if (removed.length) {
            await this.config.models.ChatroomMember.removeMany(removed.map((member) => member.id));
        }

        await this.join(room.id, [me, ...members]);

        if (renamed) await this.config.models.Chatroom.rename(room.id, target.name);

        if (trusted && chat.hierarchy) {
            await this.config.models.Chatroom.setExternalMetadata(external.id, {
                parent: target.parent,
                hierarchy: chat.hierarchy,
            });
        }

        if (removed.length || added.length || renamed) {
            for (const member of removed) {
                if (member.username) this.notify(member.username, { type: 'chatroom:delete', data: { id: room.id } });
            }

            await this.notifyRoom(room.id);
        }

        return renamed ? await this.room(room.id) : room;
    }

    /** The owner of a Group announced over TAK that it was deleted */
    private async deletedTAK(sender: ChatMember, group: string): Promise<void> {
        const owned = await this.config.models.Chatroom.externalRole(TAK.TAKSystem, group, sender.uid);

        if (!owned || owned.role !== ChatMemberRole.OWNER) return;

        const members = await this.members(owned.chatroom);

        // A Group owned by a user of this server is only deleted by them through the API
        if (members.some((member) => member.role === ChatMemberRole.OWNER && member.username)) return;

        await this.config.models.Chatroom.remove(owned.chatroom);

        for (const member of members) {
            if (member.username) this.notify(member.username, { type: 'chatroom:delete', data: { id: owned.chatroom } });
        }
    }
}
