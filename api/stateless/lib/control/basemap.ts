import path from 'node:path';
import jwt from 'jsonwebtoken';
import Err from '@openaddresses/batch-error';
import { bbox } from '@turf/bbox';
import { Static, Type } from '@sinclair/typebox';
import type { GenericListInput } from '@openaddresses/batch-generic';
import { isSafeUrl, fetch as safeFetch } from '@tak-ps/node-safeurl';
import { Basemap as BasemapParser } from '@tak-ps/node-cot';
import type ConfigStateless from '../../config.js';
import { AuthUser, AuthResource } from '../../../common/auth.js';
import { canReadScoped, canWriteScoped } from '../../../common/access.js';
import { toEnum, Basemap_Format, Basemap_Type, BasemapTerrain_Encoding } from '../../../common/enums.js';
import { OptionalTileJSON, BasemapImportAuth, BasemapImportIconset } from '../../../common/types.js';
import type { BasemapFilter, BasemapListRow } from '../../../common/models/Basemap.js';
import { fromProtocol } from '../factory-basemap.js';
import { EsriBase, EsriProxyLayer } from '../esri.js';
import { isWMTSCapabilities, isWMSCapabilities, parseWMTSCapabilities } from '../wmts.js';
import { isEsriLayerURL } from '../tilejson.js';
import { isStyleJSON, importStyleJSON, resolveURL } from '../stylejson.js';
import type { StyleDocument } from '../stylejson.js';
import Sprites from '../sprites.js';
import * as Default from '../constants.js';

type BasemapRow = Awaited<ReturnType<ConfigStateless['models']['Basemap']['from']>>;

export default class BasemapControl {
    config: ConfigStateless;

    constructor(config: ConfigStateless) {
        this.config = config;
    }

    #format(value: string): string {
        if (value === 'jpg') return 'jpeg';
        if (value === 'pbf') return 'mvt';
        return value;
    }

    augment<T extends BasemapListRow>(basemap: T) {
        return {
            ...basemap,
            bounds: basemap.bounds ? bbox(basemap.bounds) : undefined,
            center: basemap.center ?? undefined,
            actions: fromProtocol(basemap.protocol, basemap).actions(),
        };
    }

    async list(query: Omit<GenericListInput, 'where'> & Omit<BasemapFilter, 'types'> & {
        type?: Basemap_Type | Array<Basemap_Type>;
    }) {
        const { type, ...rest } = query;

        const filter = {
            ...rest,
            types: Array.isArray(type)
                ? type
                : (type ? [type] : [Basemap_Type.RASTER, Basemap_Type.VECTOR, Basemap_Type.TERRAIN]),
        };

        const list = await this.config.models.Basemap.filtered(filter);

        const collections = filter.collection
            ? []
            : await this.config.models.Basemap.filteredCollections(filter);

        return {
            total: list.total,
            collections,
            items: list.items.map(basemap => this.augment(basemap)),
        };
    }

    /** Users are only shown Server children and their own */
    async children(
        parent: number,
        user?: AuthUser,
    ) {
        const children = await this.config.models.Basemap.children(parent, {
            limit: Default.Limit.maximum,
            visible: !user || user.is_admin() ? undefined : user.email,
        });

        return children.items.map(child => this.augment(child));
    }

    async hasChildren(basemapid: number): Promise<boolean> {
        const children = await this.config.models.Basemap.children(basemapid, { limit: 1 });

        return children.total > 0;
    }

    async validateParent(
        parentid: number,
        user: AuthUser,
    ): Promise<void> {
        let parent;
        try {
            parent = await this.config.models.Basemap.from(parentid);
        } catch (err) {
            if (err && typeof err === 'object' && 'status' in err && err.status === 404) {
                throw new Err(400, null, 'Parent Basemap does not exist');
            }

            throw err;
        }

        if (!canReadScoped(user, parent)) {
            throw new Err(400, null, 'You don\'t have permission to access the parent resource');
        }

        if (parent.parent !== null) {
            throw new Err(400, null, 'Basemaps can only be nested a single level deep');
        }
    }

    /**
     * Users may read server basemaps and their own; admins may read any.
     * Basemap sharing tokens may read only the basemap they were minted for while sharing stays enabled.
     */
    assertAccess(
        auth: AuthUser | AuthResource,
        basemap: { name: string; username: string | null; sharing_enabled: boolean; sharing_token: string | null },
    ): void {
        if (auth instanceof AuthUser) {
            if (!canReadScoped(auth, basemap)) {
                throw new Err(400, null, 'You don\'t have permission to access this resource');
            }
        } else if (auth instanceof AuthResource) {
            if (basemap.sharing_enabled === false) {
                throw new Err(400, null, `Sharing for ${basemap.name} is disabled`);
            } else if (basemap.sharing_token !== auth.token) {
                throw new Err(400, null, 'You don\'t have permission to access this resource');
            }
        }
    }

    async from(auth: AuthUser | AuthResource, id: number): Promise<BasemapRow> {
        const basemap = await this.config.models.Basemap.from(id);

        this.assertAccess(auth, basemap);

        return basemap;
    }

    async fromWritable(user: AuthUser, id: number): Promise<BasemapRow> {
        const basemap = await this.config.models.Basemap.from(id);

        this.assertWrite(user, basemap);

        return basemap;
    }

    async fromUnchecked(id: number): Promise<BasemapRow> {
        return await this.config.models.Basemap.from(id);
    }

    /** Users may change only their own basemaps; server basemaps and those of other users are limited to admins */
    assertWrite(
        user: AuthUser,
        basemap: { username: string | null },
    ): void {
        if (canWriteScoped(user, basemap)) return;

        if (basemap.username) {
            throw new Err(400, null, 'You don\'t have permission to access this resource');
        } else if (!user.impersonate) {
            throw new Err(400, null, 'Only System Admin can edit Server Resources');
        }
    }

    sharingToken(basemapid: number): string {
        return `etl.${jwt.sign({ id: basemapid, access: 'basemap', internal: true, t: +new Date() }, this.config.SigningSecret)}`;
    }

    /** Persist an Iconset returned by an import alongside its Icons, returning the Iconset UID */
    async createIconset(
        iconset: Static<typeof BasemapImportIconset>,
        username: string | null,
    ): Promise<string> {
        if (await this.config.models.Iconset.exists(iconset.uid)) {
            throw new Err(400, null, `Iconset ${iconset.uid} already exists`);
        }

        const icons = [];
        for (const icon of iconset.icons) {
            try {
                await Sprites.validate({
                    name: `${icon.name}${icon.format}`,
                    data: icon.data,
                });
            } catch (err) {
                if (err instanceof Err) throw err;
                throw new Err(400, err instanceof Error ? err : new Error(String(err)), `Icon ${icon.name}: ${err instanceof Error ? err.message : String(err)}`);
            }

            icons.push({
                name: icon.name,
                format: icon.format.toLowerCase(),
                iconset: iconset.uid,
                path: `${iconset.uid}/${icon.name}`,
                data: icon.data,
                type2525b: icon.type2525b,
            });
        }

        await this.config.models.Iconset.generate({
            uid: iconset.uid,
            version: iconset.version,
            name: iconset.name,
            skip_resize: iconset.skip_resize,
            username,
        });

        if (icons.length) {
            await this.config.models.Icon.generate(icons);
            await Sprites.regen(this.config, iconset.uid);
        }

        return iconset.uid;
    }

    /** An ArcGIS MapServer layer is Vector if it reports a geometry type */
    async mapServerType(url: string): Promise<Basemap_Type> {
        if (process.env.StackName !== 'test') {
            const { safe, reason } = await isSafeUrl(url);
            if (!safe) throw new Err(400, null, `Blocked URL: ${reason}`);
        }

        const metaURL = new URL(url);
        metaURL.searchParams.set('f', 'json');
        const metaRes = await safeFetch(metaURL, {
            safeUrl: process.env.StackName !== 'test',
            maxBytes: Default.ExternalResponseBytes,
        });
        const meta = await metaRes.json() as { geometryType?: string };

        return meta.geometryType ? Basemap_Type.VECTOR : Basemap_Type.RASTER;
    }

    /** Extract Basemap fields from a TAK customMapSource XML document */
    importXML(xml: string) {
        const imported: {
            name?: string;
            type: Basemap_Type;
            tiles?: string[];
            attribution?: string;
            bounds?: [number, number, number, number];
            center?: number[];
            minzoom?: number;
            maxzoom?: number;
            format?: Basemap_Format;
            serverParts?: string;
        } = {
            type: Basemap_Type.RASTER,
        };

        const map = BasemapParser.parse(xml).raw.customMapSource;
        if (!map) return imported;

        imported.name = map.name._text;
        imported.minzoom = map.minZoom._text;
        imported.maxzoom = map.maxZoom._text;
        if (map.url) imported.tiles = [map.url._text];

        if (map.serverParts?._text) {
            imported.serverParts = map.serverParts._text;
        }

        if (map.tileType) {
            imported.format = toEnum.fromString(
                Type.Enum(Basemap_Format),
                this.#format(map.tileType._text.replace(/^image\//, '')),
            );
        }

        return imported;
    }

    /** Extract Basemap fields from an ArcGIS service, WMTS capabilities, StyleJSON or TileJSON URL */
    async import(
        rawURL: string,
        auth?: Static<typeof BasemapImportAuth>,
    ): Promise<Static<typeof OptionalTileJSON>> {
        // Strip quotes from URL if present (can happen when URL is passed as JSON string)
        const cleanURL = String(rawURL).replace(/^"|"$/g, '').replace(/^'|'$/g, '');

        let url: URL;
        try {
            url = new URL(cleanURL);
        } catch (err) {
            throw new Err(400, err instanceof Error ? err : new Error(String(err)), 'Invalid URL');
        }

        if (process.env.StackName !== 'test') {
            const { safe, reason } = await isSafeUrl(cleanURL);
            if (!safe) throw new Err(400, null, `Blocked URL: ${reason}`);
        }

        if (isEsriLayerURL(String(url))) {
            const esriAuth = auth?.username && auth?.password
                ? {
                        username: auth.username,
                        password: auth.password,
                        referer: auth.referer || this.config.API_URL,
                        expiration: auth.expiration,
                    }
                : undefined;

            const base = await EsriBase.from(url, esriAuth);
            const layer = new EsriProxyLayer(base);
            const tilejson = await layer.tilejson();

            if (tilejson.type !== Basemap_Type.VECTOR) return tilejson;

            return {
                ...tilejson,
                ...await layer.style(tilejson.name),
            };
        }

        const tjres = await safeFetch(url, {
            safeUrl: process.env.StackName !== 'test',
            maxBytes: Default.ExternalResponseBytes,
        });
        if (!tjres.ok) {
            throw new Err(400, new Error(await tjres.text()), 'Unable to fetch TileJSON from source URL');
        }

        const tjtext = (await tjres.text()).replace(/^\uFEFF/, '').trim();

        if (tjtext.startsWith('<')) {
            if (isWMTSCapabilities(tjtext)) {
                return parseWMTSCapabilities(tjtext, { layer: url.searchParams.get('layer') });
            } else if (isWMSCapabilities(tjtext)) {
                throw new Err(400, null, 'WMS services are not supported - provide a TileJSON, WMTS capabilities, or ArcGIS service URL');
            }

            throw new Err(400, null, 'URL returned XML instead of TileJSON - only TileJSON and WMTS capabilities documents are supported');
        }

        let tjbody: unknown;
        try {
            tjbody = JSON.parse(tjtext);
        } catch (err) {
            throw new Err(400, err instanceof Error ? err : new Error(String(err)), 'URL did not return a valid TileJSON document');
        }

        if (isStyleJSON(tjbody)) return await this.#importStyle(tjbody, url);

        return this.#tilejson(tjbody, url);
    }

    /** Extract Basemap fields from a MapLibre Style document and the vector source it draws from */
    async #importStyle(doc: StyleDocument, url: URL): Promise<Static<typeof OptionalTileJSON>> {
        const load = async (target: string): Promise<Buffer> => {
            const res = await safeFetch(target, {
                safeUrl: process.env.StackName !== 'test',
                maxBytes: Default.ExternalResponseBytes,
            });

            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            return Buffer.from(await res.arrayBuffer());
        };

        const { name, source, style, iconset, warnings } = await importStyleJSON(doc, { url, load });

        let imported: Static<typeof OptionalTileJSON>;
        if (typeof source.url === 'string') {
            const sourceURL = resolveURL(source.url, url);

            let body: unknown;
            try {
                body = JSON.parse((await load(sourceURL)).toString('utf8').replace(/^\uFEFF/, ''));
            } catch (err) {
                throw new Err(400, err instanceof Error ? err : new Error(String(err)), 'Unable to fetch TileJSON for the StyleJSON vector source');
            }

            imported = this.#tilejson(body, new URL(sourceURL));
        } else {
            imported = this.#tilejson(source, url);
        }

        if (!imported.tiles?.length) throw new Err(400, null, 'StyleJSON vector source does not provide a tile URL');

        return {
            ...imported,
            name: name ?? imported.name,
            type: Basemap_Type.VECTOR,
            format: Basemap_Format.MVT,
            style,
            iconset,
            warnings,
        };
    }

    #tilejson(tjbody: unknown, base: URL): Static<typeof OptionalTileJSON> {
        const imported: Static<typeof OptionalTileJSON> = {
            type: Basemap_Type.RASTER,
        };

        if (!tjbody || typeof tjbody !== 'object' || Array.isArray(tjbody)) {
            throw new Err(400, null, 'URL did not return a valid TileJSON document');
        }

        const body = tjbody as {
            name?: string;
            attribution?: string;
            maxzoom?: number;
            minzoom?: number;
            tileSize?: number;
            vector_layers?: unknown;
            tiles?: unknown;
            encoding?: string;
        };

        if (body.name) imported.name = body.name;
        if (body.attribution) imported.attribution = body.attribution;
        if (body.maxzoom !== undefined) imported.maxzoom = body.maxzoom;
        if (body.minzoom !== undefined) imported.minzoom = body.minzoom;
        if (body.tileSize !== undefined) imported.tileSize = body.tileSize;
        if (Array.isArray(body.vector_layers)) imported.vector_layers = body.vector_layers;
        if (Array.isArray(body.tiles) && body.tiles.length) {
            imported.tiles = [resolveURL(String(body.tiles[0]), base)
                .replace('{z}', '{$z}')
                .replace('{x}', '{$x}')
                .replace('{y}', '{$y}')];
        }

        if (imported.tiles && imported.tiles.length) {
            const tileURL = new URL(imported.tiles[0]);
            imported.format = toEnum.fromString(
                Type.Enum(Basemap_Format),
                this.#format(path.parse(tileURL.pathname).ext.replace('.', '')),
            );
        }

        if (body.encoding) {
            const encoding = toEnum.fromString(Type.Enum(BasemapTerrain_Encoding), String(body.encoding));
            if (encoding) {
                imported.encoding = encoding;
                imported.type = Basemap_Type.TERRAIN;
            }
        }

        return imported;
    }
}
