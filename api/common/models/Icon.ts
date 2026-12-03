import Modeler, { GenericListInput, Param } from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as pgschema from '../schema.js';
import { sql, eq, asc, desc } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import IconsetModel from './Iconset.js';
import type { ResourceCreationScope } from '../auth.js';

export type Icon = {
    id: number;
    created: string;
    updated: string;
    name: string;
    format: string;
    iconset: string;
    type2525b: string;
    data: string;
    path: string;
    username: string;
};

export type IconList = {
    total: number;
    items: Array<Icon>;
};

export default class IconModel extends Modeler<typeof pgschema.Icon> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, pgschema.Icon);
    }

    async list(query: GenericListInput = {}): Promise<IconList> {
        const order = query.order && query.order === 'desc' ? desc : asc;
        const orderBy = order(query.sort ? this.key(query.sort) : this.requiredPrimaryKey());

        const limit = query.limit || 10;

        const partial = this.pool.select({
            count: sql<string>`count(*) OVER()`.as('count'),
            id: pgschema.Icon.id,
            created: pgschema.Icon.created,
            updated: pgschema.Icon.updated,
            name: pgschema.Icon.name,
            format: pgschema.Icon.format,
            iconset: pgschema.Icon.iconset,
            type2525b: pgschema.Icon.type2525b,
            data: pgschema.Icon.data,
            path: pgschema.Icon.path,
            username: pgschema.Iconset.username,
        }).from(this.generic)
            .leftJoin(pgschema.Iconset, eq(pgschema.Iconset.uid, pgschema.Icon.iconset))
            .where(query.where)
            .orderBy(orderBy);

        if (limit !== Infinity) {
            partial
                .limit(limit)
                .offset((query.page || 0) * limit);
        }

        const pgres = await partial;

        if (pgres.length === 0) {
            return { total: 0, items: [] };
        } else {
            return {
                total: parseInt(pgres[0].count),
                items: pgres.map((t) => {
                    return t as Icon;
                }),
            };
        }
    }

    /** Icons of the given Iconset, or when omitted of Server Iconsets and those owned by the user */
    async filtered(query: Omit<GenericListInput, 'where'> & {
        filter: string;
        username: string;
        iconset?: string;
        scope?: `${ResourceCreationScope}`;
    }): Promise<IconList> {
        const { filter, username, iconset, scope, ...list } = query;

        return await this.list({
            ...list,
            where: sql`
                icons.name ~* ${filter}
                AND (${Param(iconset)}::TEXT IS NULL OR ${Param(iconset)}::TEXT = iconset)
                AND (${Param(iconset)}::TEXT IS NOT NULL OR username IS NULL OR username = ${username})
                AND ${IconsetModel.scope(scope)}
            `,
        });
    }

    async listByIconset(iconset: string): Promise<IconList> {
        return await this.list({
            limit: Infinity,
            where: sql`iconset = ${iconset}`,
        });
    }

    async fromIconset(iconset: string, id: number | string): Promise<InferSelectModel<typeof pgschema.Icon>> {
        return await this.from(sql`${iconset} = iconset AND id = ${id}`);
    }

    /** Find an Icon by its full path, or by its extensionless path or name when the format matches or is omitted */
    async fromPath(iconset: string, icon: {
        path: string;
        pathNoExt: string;
        name: string;
        format: string;
    }): Promise<InferSelectModel<typeof pgschema.Icon>> {
        return await this.from(sql`
            iconset = ${iconset}
            AND (
                path = ${icon.path}
                OR (
                    path = ${icon.pathNoExt}
                    AND (${icon.format} = '' OR format = ${icon.format})
                )
                OR (
                    name = ${icon.name}
                    AND (${icon.format} = '' OR format = ${icon.format})
                )
            )
        `);
    }

    async deleteFromIconset(iconset: string, id: number): Promise<void> {
        await this.delete(sql`
            iconset = ${iconset}
            AND id = ${id}
        `);
    }

    async deleteByIconset(iconset: string): Promise<void> {
        await this.delete(sql`iconset = ${iconset}`);
    }
}
