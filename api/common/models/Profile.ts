import Modeler from '@openaddresses/batch-generic';
import type { GenericID } from '@openaddresses/batch-generic';
import type { InferSelectModel } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import Err from '@openaddresses/batch-error';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, or, and, inArray, notInArray, asc, desc, count, getTableColumns } from 'drizzle-orm';
import type { Db } from './utils.js';
import type { ChannelDirection } from '../enums.js';
import {
    Profile, ProfileAgency, ProfileSession, ProfileSetting, ProfileFile, Chatroom, ChatroomMember, ChatMessage, ChatReaction,
    ProfileVideo, ProfileFeature, ProfileFusionSource, ProfileToken, ProfileInterest, ProfilePaging,
    ProfilePasskey, ProfilePasskeyChallenge, ScimGroup, ScimGroupMember, VideoLease, Errors, Import, Basemap,
    CoreEntity, CoreForm, CoreFormResponse, Connection, Layer, Data,
} from '../schema.js';

/** Usernames are case insensitive - every Profile is stored under its lowercase form */
export function canonicalUsername(username: string): string {
    return username.trim().toLowerCase();
}

export default class ProfileModel extends Modeler<typeof Profile> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Profile);
    }

    async from(id: GenericID): Promise<InferSelectModel<typeof Profile>> {
        return await super.from(typeof id === 'string' ? canonicalUsername(id) : id);
    }

    async optional(username: string): Promise<InferSelectModel<typeof Profile> | undefined> {
        const profiles = await this.pool.select()
            .from(Profile)
            .where(eq(Profile.username, canonicalUsername(username)));

        return profiles[0];
    }

    async commit(id: GenericID, values: PgUpdateSetSource<typeof Profile>): Promise<InferSelectModel<typeof Profile>> {
        return await super.commit(typeof id === 'string' ? canonicalUsername(id) : id, values);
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

    /**
     * Enabled users that are members of any of the given TAK Channels in one of the
     * given directions, each with the given Channels they are a member of
     */
    async listContacts(query: {
        channels: Array<number>;
        directions: Array<ChannelDirection>;
        filter: string;
        sort: 'name' | 'username';
        order: string;
        limit: number;
        page: number;
    }) {
        const column = query.sort === 'username' ? this.generic.username : this.generic.name;

        const pgres = await this.pool.select({
            count: sql<string>`count(*) OVER()`.as('count'),
            uuid: this.generic.uuid,
            username: this.generic.username,
            name: this.generic.name,
            channels: sql<Array<number>>`array_agg(DISTINCT ${ScimGroup.bitpos} ORDER BY ${ScimGroup.bitpos})`.as('channels'),
        })
            .from(this.generic)
            .innerJoin(ScimGroupMember, eq(ScimGroupMember.username, this.generic.username))
            .innerJoin(ScimGroup, eq(ScimGroup.id, ScimGroupMember.group))
            .where(and(
                eq(this.generic.disabled, false),
                inArray(ScimGroup.bitpos, query.channels),
                inArray(ScimGroup.direction, query.directions),
                sql`(
                    ${this.generic.username} ~* ${query.filter}
                    OR ${this.generic.name} ~* ${query.filter}
                    OR EXISTS (
                        SELECT 1
                            FROM ${ProfileSetting}
                            WHERE ${ProfileSetting.username} = ${this.generic.username}
                                AND ${ProfileSetting.key} = 'tak::callsign'
                                AND ${ProfileSetting.value} ~* ${query.filter}
                    )
                )`,
            ))
            .groupBy(this.generic.username)
            .orderBy(query.order === 'desc' ? desc(column) : asc(column), this.generic.username)
            .limit(query.limit)
            .offset(query.page * query.limit);

        return {
            total: pgres.length ? parseInt(pgres[0].count) : 0,
            items: pgres.map(({ count: _count, ...contact }) => contact),
        };
    }

    /**
     * Page through Profiles in username order, optionally restricted to a single username or external ID
     *
     * Profiles provisioned before external IDs were stored are matched by an external ID that is their username
     */
    async page(query: {
        username?: string;
        external_id?: string;
        limit: number;
        offset: number;
    }) {
        let where = query.username ? eq(this.generic.username, query.username) : undefined;

        if (query.external_id) {
            where = or(
                eq(this.generic.external_id, query.external_id),
                eq(this.generic.username, canonicalUsername(query.external_id)),
            );
        }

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

    /** The Profile an Identity Provider knows by the given external ID */
    async fromExternal(external_id: string): Promise<InferSelectModel<typeof Profile> | undefined> {
        const profiles = await this.pool
            .select()
            .from(this.generic)
            .where(eq(this.generic.external_id, external_id))
            .limit(1);

        return profiles[0];
    }

    /** The Profile linked to the given subject at the OIDC Identity Provider */
    async fromSubject(oidc_sub: string): Promise<InferSelectModel<typeof Profile> | undefined> {
        const profiles = await this.pool
            .select()
            .from(this.generic)
            .where(eq(this.generic.oidc_sub, oidc_sub))
            .limit(1);

        return profiles[0];
    }

    /** Usernames of the members of an Agency */
    async agencyMembers(agency: number): Promise<Array<string>> {
        const members = await this.pool.select({ username: ProfileAgency.username })
            .from(ProfileAgency)
            .where(eq(ProfileAgency.agency, agency))
            .orderBy(ProfileAgency.username);

        return members.map(member => member.username);
    }

    /** Make the members of an Agency exactly the given usernames - usernames without a Profile are ignored */
    async setAgencyMembers(agency: number, usernames: Array<string>): Promise<void> {
        await this.pool.transaction(async (tx) => {
            await tx.delete(ProfileAgency)
                .where(and(
                    eq(ProfileAgency.agency, agency),
                    usernames.length ? notInArray(ProfileAgency.username, usernames) : undefined,
                ));

            if (!usernames.length) return;

            await tx.insert(ProfileAgency)
                .select(
                    tx.select({
                        username: Profile.username,
                        agency: sql<number>`${agency}::integer`.as('agency'),
                    })
                        .from(Profile)
                        .where(inArray(Profile.username, usernames)),
                )
                .onConflictDoNothing();
        });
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
