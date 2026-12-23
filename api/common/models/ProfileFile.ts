import Err from '@openaddresses/batch-error';
import type { GenericList, GenericListInput } from '@openaddresses/batch-generic';
import OwnedModeler from './Owned.js';
import { Static } from '@sinclair/typebox';
import { ProfileFileResponse } from '../types.js';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { ProfileFile, ProfileFileChannel } from '../schema.js';
import { SQL, is, sql, eq, asc, desc } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';

export default class ProfileFileModel extends OwnedModeler<typeof ProfileFile> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, ProfileFile, { status: 403, message: 'You do not have permission to modify this asset' });
    }

    async augmented_from(id: unknown): Promise<Static<typeof ProfileFileResponse>> {
        const SubTable = this.pool
            .select({
                file: ProfileFileChannel.file,
                channels: sql`JSON_AGG(profile_file_channel.channel::INTEGER ORDER BY profile_file_channel.channel::INTEGER)`.as('channels'),
            })
            .from(ProfileFileChannel)
            .groupBy(ProfileFileChannel.file)
            .as('channels');

        const pgres = await this.pool
            .select({
                file: ProfileFile,
                channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
            })
            .from(ProfileFile)
            .leftJoin(SubTable, eq(ProfileFile.id, SubTable.file))
            .where(is(id, SQL) ? id as SQL<unknown> : eq(this.requiredPrimaryKey(), id))
            .limit(1);

        if (pgres.length !== 1) throw new Err(404, null, `Item Not Found`);

        return {
            ...pgres[0].file,
            channels: pgres[0].channels,
        } as Static<typeof ProfileFileResponse>;
    }

    async augmented_list(query: GenericListInput = {}): Promise<GenericList<Static<typeof ProfileFileResponse>>> {
        const order = query.order && query.order === 'desc' ? desc : asc;
        const orderBy = order(query.sort ? this.key(query.sort) : this.requiredPrimaryKey());

        const SubTable = this.pool
            .select({
                file: ProfileFileChannel.file,
                channels: sql`JSON_AGG(profile_file_channel.channel::INTEGER ORDER BY profile_file_channel.channel::INTEGER)`.as('channels'),
            })
            .from(ProfileFileChannel)
            .groupBy(ProfileFileChannel.file)
            .as('channels');

        const pgres = await this.pool
            .select({
                count: sql<string>`count(*) OVER()`.as('count'),
                file: ProfileFile,
                channels: sql`COALESCE(${SubTable.channels}, '[]'::JSON)`.as('channels'),
            })
            .from(ProfileFile)
            .leftJoin(SubTable, eq(ProfileFile.id, SubTable.file))
            .where(query.where)
            .orderBy(orderBy)
            .limit(query.limit || 10)
            .offset((query.page || 0) * (query.limit || 10));

        if (pgres.length === 0) {
            return { total: 0, items: [] };
        } else {
            return {
                total: parseInt(pgres[0].count),
                items: pgres.map((t) => {
                    return {
                        ...t.file,
                        channels: t.channels,
                    } as Static<typeof ProfileFileResponse>;
                }),
            };
        }
    }

    /** Files owned by the user or shared with one of the given channels */
    async visible(query: Omit<GenericListInput, 'where'> & {
        filter: string;
        username: string;
        channels: number[];
    }): Promise<GenericList<Static<typeof ProfileFileResponse>>> {
        const { filter, username, channels, ...list } = query;

        return await this.augmented_list({
            ...list,
            where: channels.length
                ? sql`
                    name ~* ${filter}
                    AND (
                        username = ${username}
                        OR EXISTS (
                            SELECT 1
                            FROM profile_file_channel
                            WHERE profile_file_channel.file = profile_files.id
                            AND profile_file_channel.channel IN ${channels}
                        )
                    )
                `
                : sql`
                    name ~* ${filter}
                    AND username = ${username}
                `,
        });
    }

    async countByIconset(iconset: string): Promise<number> {
        return await this.count({
            where: sql`
              iconset = ${iconset}
            `,
        });
    }

    /** Every File beneath the given File in the parent tree */
    async descendants(id: string): Promise<Array<InferSelectModel<typeof ProfileFile>>> {
        const files: Array<InferSelectModel<typeof ProfileFile>> = [];

        const parents = [id];
        for (let index = 0; index < parents.length; index++) {
            const children = await this.pool.select().from(ProfileFile)
                .where(eq(ProfileFile.parent, parents[index]));

            files.push(...children);
            parents.push(...children.map(child => child.id));
        }

        return files;
    }

    /** Replace the TAK Channels a File is shared with */
    async setChannels(id: string, channels: number[]): Promise<void> {
        await this.pool.delete(ProfileFileChannel)
            .where(eq(ProfileFileChannel.file, id));

        if (channels.length > 0) {
            await this.pool.insert(ProfileFileChannel)
                .values(channels.map(ch => ({
                    file: id,
                    channel: BigInt(ch),
                })));
        }
    }
}
