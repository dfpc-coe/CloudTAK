import Modeler from '@openaddresses/batch-generic';
import Err from '@openaddresses/batch-error';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, or, inArray, asc, desc, count, getTableColumns } from 'drizzle-orm';
import {
    Profile, ProfileSession, ProfileSetting, ProfileFile, Chatroom, ChatroomMember, ChatMessage, ChatReaction,
    ProfileVideo, ProfileFeature, ProfileFusionSource, ProfileToken, ProfileInterest, ProfilePaging,
    ProfilePasskey, ProfilePasskeyChallenge, VideoLease, Errors, Import, Basemap,
    CoreEntity, CoreForm, CoreFormResponse, Connection, Layer, Data,
} from '../schema.js';

/** Either the pool or a transaction on it */
type Db = Pick<PostgresJsDatabase<Record<string, unknown>>, 'select' | 'update' | 'delete'>;

export default class ProfileModel extends Modeler<typeof Profile> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Profile);
    }

    async listUsers(query: {
        filter: string;
        disabled?: boolean;
        sort: string;
        order: string;
        limit: number;
        page: number;
    }) {
        const columns = getTableColumns(this.generic);
        const column = columns[query.sort as keyof typeof columns];
        if (!column) throw new Err(400, null, `Invalid sort: ${query.sort}`);

        // Users that have never logged in (SCIM provisioned) sort after every real login
        let orderBy = query.order === 'desc' ? desc(column) : asc(column);
        if (query.sort === 'last_login') {
            orderBy = query.order === 'desc' ? sql`${column} DESC NULLS LAST` : sql`${column} ASC NULLS FIRST`;
        }

        const pgres = await this.pool.select({
            count: sql<string>`count(*) OVER()`.as('count'),
            profile: this.generic,
        })
            .from(this.generic)
            .where(sql`
                (username ~* ${query.filter} OR name ~* ${query.filter})
                ${query.disabled === undefined ? sql`` : sql`AND disabled = ${query.disabled}`}
            `)
            .orderBy(orderBy)
            .limit(query.limit)
            .offset(query.page * query.limit);

        return {
            total: pgres.length ? parseInt(pgres[0].count) : 0,
            items: pgres.map(row => row.profile),
        };
    }

    /** Page through Profiles in username order, optionally restricted to a single username */
    async page(query: {
        username?: string;
        limit: number;
        offset: number;
    }) {
        const where = query.username ? eq(this.generic.username, query.username) : undefined;

        const [{ total }] = await this.pool
            .select({ total: count() })
            .from(this.generic)
            .where(where);

        const items = await this.pool
            .select()
            .from(this.generic)
            .where(where)
            .orderBy(this.generic.username)
            .limit(query.limit)
            .offset(query.offset);

        return { total, items };
    }

    async eraseVideo(username: string, db: Db = this.pool): Promise<void> {
        const owned = (await db.select({ id: VideoLease.id }).from(VideoLease).where(eq(VideoLease.username, username)))
            .map(lease => lease.id);

        // Other users may have subscribed to a Lease owned by the erased user
        await db.delete(ProfileVideo).where(owned.length
            ? or(eq(ProfileVideo.username, username), inArray(ProfileVideo.lease, owned))
            : eq(ProfileVideo.username, username));
        await db.delete(VideoLease).where(eq(VideoLease.username, username));
    }

    async eraseFiles(username: string, db: Db = this.pool): Promise<void> {
        await db.delete(ProfileFile).where(eq(ProfileFile.username, username));
    }

    /**
     * Delete the remaining rows owned by a user followed by the Profile itself
     *
     * @param username - Username of the Profile to erase
     * @param uid - TAK UID of the Profile, used for chat membership
     */
    async erase(username: string, uid: string, db: Db = this.pool): Promise<void> {
        await db.delete(Basemap).where(eq(Basemap.username, username));
        await db.delete(Import).where(eq(Import.username, username));
        await db.delete(Errors).where(eq(Errors.username, username));

        await db.delete(ChatMessage).where(eq(ChatMessage.sender_uid, uid));
        await db.delete(ChatReaction).where(eq(ChatReaction.uid, uid));
        await db.delete(ChatroomMember).where(eq(ChatroomMember.uid, uid));
        await db.delete(Chatroom).where(sql`
            NOT EXISTS (
                SELECT 1
                    FROM chatroom_member
                    WHERE chatroom_member.chatroom = chatroom.id
                        AND chatroom_member.username IS NOT NULL
            )
        `);
        await db.delete(ProfileFeature).where(eq(ProfileFeature.username, username));
        await db.delete(ProfileFusionSource).where(eq(ProfileFusionSource.username, username));
        await db.delete(ProfileToken).where(eq(ProfileToken.username, username));
        await db.delete(ProfileInterest).where(eq(ProfileInterest.username, username));
        await db.delete(ProfilePaging).where(eq(ProfilePaging.username, username));
        await db.delete(ProfileSession).where(eq(ProfileSession.username, username));
        await db.delete(ProfilePasskey).where(eq(ProfilePasskey.username, username));
        await db.delete(ProfilePasskeyChallenge).where(eq(ProfilePasskeyChallenge.key, `reg:${username}`));
        await db.delete(ProfileSetting).where(eq(ProfileSetting.username, username));

        await db.delete(CoreFormResponse).where(eq(CoreFormResponse.username, username));
        await db.delete(CoreForm).where(eq(CoreForm.username, username));
        await db.delete(CoreEntity).where(eq(CoreEntity.username, username));

        await db.update(Connection).set({ username: null }).where(eq(Connection.username, username));
        await db.update(Layer).set({ username: null }).where(eq(Layer.username, username));
        await db.update(Data).set({ username: null }).where(eq(Data.username, username));

        await db.delete(Profile).where(eq(Profile.username, username));
    }
}
