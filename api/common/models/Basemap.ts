import Modeler, { GenericListInput, Param } from '@openaddresses/batch-generic';
import { Static, Type } from '@sinclair/typebox';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { Basemap, BasemapVector, BasemapRaster, BasemapTerrain } from '../schema.js';
import { desc, eq, sql, type SQL, type InferInsertModel, type InferSelectModel } from 'drizzle-orm';
import { Basemap_Type } from '../enums.js';
import type { ResourceCreationScope } from '../auth.js';
import type { PgInsertValue, PgUpdateSetSource } from 'drizzle-orm/pg-core';

export const BasemapCollection = Type.Object({
    name: Type.String(),
});

type SpecificInput = Partial<Omit<InferInsertModel<typeof BasemapVector>, 'id' | 'basemap'>>
    & Partial<Omit<InferInsertModel<typeof BasemapTerrain>, 'id' | 'basemap'>>;

export type BasemapInput = PgInsertValue<typeof Basemap> & SpecificInput;

export type BasemapPatch = PgUpdateSetSource<typeof Basemap> & SpecificInput;

export type BasemapRow = InferSelectModel<typeof Basemap>
    & Omit<InferSelectModel<typeof BasemapVector>, 'id' | 'basemap'>
    & Partial<Omit<InferSelectModel<typeof BasemapTerrain>, 'id' | 'basemap'>>;

export type BasemapListRow = InferSelectModel<typeof Basemap>
    & Partial<Omit<InferSelectModel<typeof BasemapVector>, 'id' | 'basemap'>>
    & Partial<Omit<InferSelectModel<typeof BasemapTerrain>, 'id' | 'basemap'>>;

export type BasemapFilter = {
    filter: string;
    overlay: boolean;
    hidden?: boolean | null;
    snapping?: boolean;
    types: Array<Basemap_Type>;
    collection?: string;
    scope?: `${ResourceCreationScope}`;
    /** Limit to Server Basemaps and those owned by this user */
    visible?: string;
    /** Limit to Basemaps owned by this user */
    username?: string | null;
};

export default class BasemapModel extends Modeler<typeof Basemap> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Basemap);
    }

    async generate(input: BasemapInput): Promise<BasemapRow>;
    async generate(input: Array<PgInsertValue<typeof Basemap>>): Promise<Array<InferSelectModel<typeof Basemap>>>;
    async generate(
        input: BasemapInput | Array<PgInsertValue<typeof Basemap>>,
    ): Promise<BasemapRow | Array<InferSelectModel<typeof Basemap>>> {
        if (Array.isArray(input)) return await super.generate(input);

        const base = await super.generate({
            parent: input.parent,
            name: input.name,
            url: input.url,
            protocol: input.protocol,
            bounds: input.bounds,
            center: input.center,
            minzoom: input.minzoom,
            maxzoom: input.maxzoom,
            format: input.format,
            type: input.type,
            username: input.username,
            sharing_enabled: input.sharing_enabled,
            sharing_token: input.sharing_token,
            hidden: input.hidden,
            tilesize: input.tilesize,
            attribution: input.attribution,
            collection: input.collection,
            frequency: input.frequency,
            scheme: input.scheme,
            overlay: input.overlay,
            tilejson: input.tilejson,
            args: input.args,
        });

        if (input.type === Basemap_Type.VECTOR) {
            await this.pool.insert(BasemapVector).values({
                basemap: base.id,
                styles: input.styles,
                iconset: input.iconset,
                snapping_enabled: input.snapping_enabled,
                title: input.title,
                snapping_layer: input.snapping_layer,
            });
        } else if (input.type === Basemap_Type.TERRAIN) {
            await this.pool.insert(BasemapTerrain).values({
                basemap: base.id,
                encoding: input.encoding,
            });
        } else {
            await this.pool.insert(BasemapRaster).values({
                basemap: base.id,
            });
        }

        return this.from(base.id);
    }

    async from(id: number): Promise<BasemapRow> {
        const base = await super.from(id);

        let specific;
        if (base.type === Basemap_Type.VECTOR) {
            const res = await this.pool.select().from(BasemapVector).where(eq(BasemapVector.basemap, base.id));
            specific = res[0];
        } else if (base.type === Basemap_Type.TERRAIN) {
            const res = await this.pool.select().from(BasemapTerrain).where(eq(BasemapTerrain.basemap, base.id));
            specific = res[0];
        } else {
            const res = await this.pool.select().from(BasemapRaster).where(eq(BasemapRaster.basemap, base.id));
            specific = res[0];
        }

        return {
            styles: [],
            iconset: '',
            snapping_enabled: false,
            title: 'callsign',
            snapping_layer: null,
            ...specific,
            ...base,
        };
    }

    async commit(id: number, input: BasemapPatch): Promise<BasemapRow> {
        const base = await super.commit(id, {
            parent: input.parent,
            name: input.name,
            url: input.url,
            protocol: input.protocol,
            bounds: input.bounds,
            center: input.center,
            minzoom: input.minzoom,
            maxzoom: input.maxzoom,
            format: input.format,
            type: input.type,
            username: input.username,
            sharing_enabled: input.sharing_enabled,
            sharing_token: input.sharing_token,
            hidden: input.hidden,
            tilesize: input.tilesize,
            attribution: input.attribution,
            collection: input.collection,
            overlay: input.overlay,
            frequency: input.frequency,
            scheme: input.scheme,
            updated: input.updated,
            tilejson: input.tilejson,
            args: input.args,
        });

        if (base.type === Basemap_Type.VECTOR) {
            const vector: SpecificInput = {};
            if (input.styles !== undefined) vector.styles = input.styles;
            if (input.iconset !== undefined) vector.iconset = input.iconset;
            if (input.snapping_enabled !== undefined) vector.snapping_enabled = input.snapping_enabled;
            if (input.title !== undefined) vector.title = input.title;
            if (input.snapping_layer !== undefined) vector.snapping_layer = input.snapping_layer;

            if (Object.keys(vector).length > 0) {
                await this.pool.insert(BasemapVector).values({
                    basemap: base.id,
                    ...vector,
                }).onConflictDoUpdate({
                    target: BasemapVector.basemap,
                    set: vector,
                });
            } else {
                await this.pool.insert(BasemapVector).values({
                    basemap: base.id,
                }).onConflictDoNothing();
            }

            await this.pool.delete(BasemapRaster).where(eq(BasemapRaster.basemap, base.id));
            await this.pool.delete(BasemapTerrain).where(eq(BasemapTerrain.basemap, base.id));
        } else if (base.type === Basemap_Type.TERRAIN) {
            const terrain: SpecificInput = {};
            if (input.encoding !== undefined) terrain.encoding = input.encoding;

            if (Object.keys(terrain).length > 0) {
                await this.pool.insert(BasemapTerrain).values({
                    basemap: base.id,
                    ...terrain,
                }).onConflictDoUpdate({
                    target: BasemapTerrain.basemap,
                    set: terrain,
                });
            } else {
                await this.pool.insert(BasemapTerrain).values({
                    basemap: base.id,
                }).onConflictDoNothing();
            }

            await this.pool.delete(BasemapRaster).where(eq(BasemapRaster.basemap, base.id));
            await this.pool.delete(BasemapVector).where(eq(BasemapVector.basemap, base.id));
        } else {
            const raster: Record<string, never> = {};

            if (Object.keys(raster).length > 0) {
                await this.pool.insert(BasemapRaster).values({
                    basemap: base.id,
                    ...raster,
                }).onConflictDoUpdate({
                    target: BasemapRaster.basemap,
                    set: raster,
                });
            } else {
                await this.pool.insert(BasemapRaster).values({
                    basemap: base.id,
                }).onConflictDoNothing();
            }

            await this.pool.delete(BasemapTerrain).where(eq(BasemapTerrain.basemap, base.id));
            await this.pool.delete(BasemapVector).where(eq(BasemapVector.basemap, base.id));
        }

        return this.from(base.id);
    }

    async delete(id: number): Promise<void> {
        await super.delete(id);
    }

    async list(query: GenericListInput = {}): Promise<{ total: number; items: Array<BasemapListRow> }> {
        // Warning: This implementation of list does NOT join specific tables on listing for performance
        // This means specific fields like 'styles' won't be in the list view unless we do manual joins here
        // However, standard Model.list usually just queries the main table.
        // If the frontend needs specific fields in list, we might need to adjust.
        // For now, let's assume listing Basemaps only needs common fields.

        const pgres = await this.pool
            .select({
                count: sql<number>`count(*) OVER()`.as('count'),
                basemap: Basemap,
                vector: BasemapVector,
                terrain: BasemapTerrain,
                raster: BasemapRaster,
            })
            .from(Basemap)
            .leftJoin(BasemapVector, eq(Basemap.id, BasemapVector.basemap))
            .leftJoin(BasemapTerrain, eq(Basemap.id, BasemapTerrain.basemap))
            .leftJoin(BasemapRaster, eq(Basemap.id, BasemapRaster.basemap))
            .where(query.where)
            .orderBy(query.order === 'desc' ? desc(sql.raw(query.sort === 'id' || !query.sort ? 'basemaps.id' : query.sort)) : sql.raw(query.sort === 'id' || !query.sort ? 'basemaps.id' : query.sort))
            .limit(query.limit || 10)
            .offset((query.page || 0) * (query.limit || 10));

        if (pgres.length === 0) {
            return { total: 0, items: [] };
        }

        return {
            total: pgres[0].count,
            items: pgres.map((row) => {
                return {
                    ...row.vector,
                    ...row.terrain,
                    ...row.raster,
                    ...row.basemap,
                };
            }),
        };
    }

    #filter(query: BasemapFilter, match: SQL): SQL {
        let scope = sql`True`;
        if (query.scope === 'server') {
            scope = sql`username IS NULL`;
        } else if (query.scope === 'user') {
            scope = sql`username IS NOT NULL`;
        }

        return sql`
            ${match}
            AND parent IS NULL
            AND (${Param(query.overlay)}::BOOLEAN = overlay)
            AND (${Param(query.hidden)}::BOOLEAN IS NULL OR ${Param(query.hidden)}::BOOLEAN = hidden)
            AND (
                ${Param(query.snapping)}::BOOLEAN IS NULL OR
                (${Param(query.snapping)}::BOOLEAN = true AND "basemaps"."id" IN (SELECT basemap FROM basemaps_vector WHERE snapping_enabled = true)) OR
                (${Param(query.snapping)}::BOOLEAN = false AND "basemaps"."id" NOT IN (SELECT basemap FROM basemaps_vector WHERE snapping_enabled = true))
            )
            AND type = ANY(ARRAY[${sql.join(query.types.map(type => sql`${type}`), sql`, `)}]::TEXT[])
            AND ${scope}
            AND (${Param(query.visible)}::TEXT IS NULL OR username IS NULL OR username = ${Param(query.visible)}::TEXT)
            AND (${Param(query.username)}::TEXT IS NULL OR username = ${Param(query.username)}::TEXT)
        `;
    }

    async filtered(query: Omit<GenericListInput, 'where'> & BasemapFilter): Promise<{ total: number; items: Array<BasemapListRow> }> {
        return await this.list({
            limit: query.limit,
            page: query.page,
            order: query.order,
            sort: query.sort,
            where: this.#filter(query, sql`
                name ~* ${Param(query.filter)}
                AND (
                    (${Param(query.collection)}::TEXT IS NULL AND collection IS NULL)
                    OR ${Param(query.collection)}::TEXT = collection
                )
            `),
        });
    }

    async filteredCollections(query: Omit<GenericListInput, 'where'> & BasemapFilter): Promise<Array<Static<typeof BasemapCollection>>> {
        return await this.collections({
            order: query.order,
            sort: query.sort,
            where: this.#filter(query, sql`collection ~* ${Param(query.filter)}`),
        });
    }

    async children(parent: number, query: {
        limit?: number;
        /** Limit to Server Basemaps and those owned by this user */
        visible?: string;
    } = {}): Promise<{ total: number; items: Array<BasemapListRow> }> {
        return await this.list({
            limit: query.limit,
            where: sql`
                parent = ${Param(parent)}::INT
                AND (${Param(query.visible)}::TEXT IS NULL OR username IS NULL OR username = ${Param(query.visible)}::TEXT)
            `,
        });
    }

    async update(id: number, input: BasemapPatch): Promise<BasemapRow> {
        return await this.commit(id, {
            updated: sql`Now()`,
            ...input,
        });
    }

    async collections(query: GenericListInput = {}): Promise<Array<Static<typeof BasemapCollection>>> {
        const pgres = await this.pool
            .select({
                name: Basemap.collection,
            })
            .from(Basemap)
            .leftJoin(BasemapVector, eq(Basemap.id, BasemapVector.basemap))
            .leftJoin(BasemapTerrain, eq(Basemap.id, BasemapTerrain.basemap))
            .leftJoin(BasemapRaster, eq(Basemap.id, BasemapRaster.basemap))
            .where(query.where)
            .groupBy(Basemap.collection)
            .orderBy(desc(Basemap.collection));

        if (pgres.length === 0) {
            return [] as Array<Static<typeof BasemapCollection>>;
        } else {
            return pgres as Array<Static<typeof BasemapCollection>>;
        }
    }
}
