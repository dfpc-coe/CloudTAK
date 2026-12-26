import { createHash } from 'crypto';
import type { Response } from 'express';
import Err from '@openaddresses/batch-error';
import { Static, Type } from '@sinclair/typebox';
import * as pmtiles from 'pmtiles';
import zlib from 'zlib';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import S3Client from './s3.js';
import auth, { tokenGrantsFile } from './auth.js';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader as Pbf } from 'pbf';
import tileCover from '@mapbox/tile-cover';
import { PromisePool } from '@supercharge/promise-pool';
// @ts-expect-error No Type Defs
import vtquery from '@mapbox/vtquery';
import { Tile } from '@tak-ps/node-tiles';
import type { TileBuffer } from './basemap/protocol.js';

const s3client = S3Client();

async function nativeDecompress(buf: ArrayBuffer, compression: pmtiles.Compression): Promise<ArrayBuffer> {
    if (compression === pmtiles.Compression.None || compression === pmtiles.Compression.Unknown) {
        return buf;
    } else if (compression === pmtiles.Compression.Gzip) {
        const buffer = zlib.gunzipSync(buf);
        return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    } else {
        throw Error('Compression method not supported');
    }
}

// Lambda needs to run with 512MB, empty function takes about 70
const CACHE = new pmtiles.ResolvedValueCache(undefined, undefined, nativeDecompress);

class S3Source implements pmtiles.Source {
    archive_name: string;

    constructor(archive_name: string) {
        this.archive_name = archive_name + '.pmtiles';
    }

    getKey() {
        return this.archive_name;
    }

    async getBytes(offset: number, length: number, signal?: AbortSignal, etag?: string): Promise<pmtiles.RangeResponse> {
        try {
            const resp = await s3client.send(new GetObjectCommand({
                Bucket: process.env.ASSET_BUCKET!,
                Key: this.archive_name,
                Range: 'bytes=' + offset + '-' + (offset + length - 1),
                IfMatch: etag,
            }));

            const arr = await resp.Body!.transformToByteArray();

            if (!arr) {
                throw new Err(500, null, 'Failed to read S3 response body');
            }

            return {
                data: arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength) as ArrayBuffer,
                etag: resp.ETag,
                expires: resp.Expires?.toISOString(),
                cacheControl: resp.CacheControl,
            };
        } catch (err) {
            if (err instanceof Error && err.name === 'NoSuchKey') {
                throw new Err(404, err, 'Key not found');
            } else if (err instanceof Error && err.name === 'PreconditionFailed') {
                throw new Err(400, err, 'ETag Mismatch');
            } else {
                throw new Err(500, err instanceof Error ? err : new Error(String(err)), 'Internal Server Error');
            }
        }
    }
}

const TILE_FORMATS = [
    [pmtiles.TileType.Mvt, 'mvt'],
    [pmtiles.TileType.Png, 'png'],
    [pmtiles.TileType.Jpeg, 'jpg'],
    [pmtiles.TileType.Webp, 'webp'],
    [pmtiles.TileType.Avif, 'avif'],
] as const;

export const TileJSON = Type.Object({
    tilejson: Type.Literal('3.0.0'),
    name: Type.String(),
    description: Type.String(),
    version: Type.Literal('1.0.0'),
    scheme: Type.Literal('xyz'),
    tiles: Type.Array(Type.String()),
    minzoom: Type.Integer(),
    maxzoom: Type.Integer(),
    bounds: Type.Array(Type.Number()),
    meta: Type.Unknown(),
    center: Type.Array(Type.Number()),
    vector_layers: Type.Optional(Type.Array(Type.Object({
        id: Type.String(),
        description: Type.Optional(Type.String()),
        minzoom: Type.Optional(Type.Integer()),
        maxzoom: Type.Optional(Type.Integer()),
        fields: Type.Optional(Type.Record(Type.String(), Type.String())),
    }))),
});

export const QueryResponse = Type.Object({
    type: Type.Literal('FeatureCollection'),
    query: Type.Object({
        lnglat: Type.Array(Type.Number()),
        zoom: Type.Number(),
        limit: Type.Number(),
    }),
    meta: Type.Object({
        z: Type.Number({
            description: 'The Zoom level the query falls in',
        }),
        x: Type.Number({
            description: 'The X ZXY coordinate the query falls in',
        }),
        y: Type.Number({
            description: 'The Y ZXY coordinate the query falls in',
        }),
    }),
    features: Type.Array(Type.Object({
        type: Type.Literal('Feature'),
        properties: Type.Record(Type.String(), Type.String()),
        geometry: Type.Object({
            type: Type.String(),
            coordinates: Type.Array(Type.Unknown()),
        }),
    })),
});

export const FeaturesResponse = Type.Object({
    type: Type.Literal('FeatureCollection'),
    features: Type.Array(Type.Object({
        type: Type.Literal('Feature'),
        properties: Type.Record(Type.String(), Type.Unknown()),
        geometry: Type.Object({
            type: Type.String(),
            coordinates: Type.Array(Type.Unknown()),
        }),
    })),
});

export const RasterTileSource = Type.Object({
    format: Type.String(),
    tileurl: Type.String(),
    minzoom: Type.Integer(),
    maxzoom: Type.Integer(),
});

const CONTENT_TYPES: Partial<Record<pmtiles.TileType, string>> = {
    [pmtiles.TileType.Mvt]: 'application/x-protobuf',
    [pmtiles.TileType.Png]: 'image/png',
    [pmtiles.TileType.Jpeg]: 'image/jpeg',
    [pmtiles.TileType.Webp]: 'image/webp',
    [pmtiles.TileType.Avif]: 'image/avif',
};

type TileFeature = {
    type: 'Feature';
    id?: string | number;
    properties: Record<string, unknown>;
    geometry: { type: string; coordinates: unknown[] };
};

export class FileTiles {
    path: string;

    constructor(path: string) {
        this.path = path;
    }

    /**
     * Resolve a tile URL on this server to its archive so hosted basemaps can
     * be read from S3 directly instead of through a loopback HTTP request.
     * Profile archives resolve only when the URL carries a token issued for that file
     */
    static fromURL(url: URL): FileTiles | null {
        let host: string;
        try {
            host = new URL(process.env.PMTILES_URL || 'http://localhost:5002').hostname;
        } catch {
            return null;
        }

        if (url.hostname !== host) return null;

        const match = url.pathname.match(/^(?:\/api)?\/tiles\/(?:public\/([^/]+)|profile\/([^/]+)\/([^/]+))\/tiles\/\d+\/\d+\/\d+\.\w+$/);
        if (!match) return null;

        if (match[1]) return new FileTiles(`public/${decodeURIComponent(match[1])}`);

        const username = decodeURIComponent(match[2]);
        const file = decodeURIComponent(match[3]);

        try {
            if (!tokenGrantsFile(auth(url.searchParams.get('token') || ''), username, file)) return null;
        } catch {
            return null;
        }

        return new FileTiles(`profile/${username}/${file}`);
    }

    /** Read a tile into memory, gunzipped. Null when the archive has no tile there */
    async buffer(z: number, x: number, y: number): Promise<TileBuffer | null> {
        const p = new pmtiles.PMTiles(new S3Source(this.path), CACHE, nativeDecompress);
        const header = await p.getHeader();

        if (z < header.minZoom || z > header.maxZoom) return null;

        const tile = await p.getZxy(z, x, y);
        if (!tile) return null;

        let data = Buffer.from(tile.data);
        if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
            data = zlib.gunzipSync(data);
        }

        return { data, contentType: CONTENT_TYPES[header.tileType] };
    }

    async rasterTileSource(token: string): Promise<Static<typeof RasterTileSource>> {
        const p = new pmtiles.PMTiles(new S3Source(this.path), CACHE, nativeDecompress);
        const header = await p.getHeader();

        let format = 'mvt';
        for (const pair of TILE_FORMATS) {
            if (header.tileType === pair[0]) {
                format = String(pair[1]);
            }
        }

        return {
            format,
            tileurl: process.env.PMTILES_URL + `/tiles/${this.path}/tiles/{z}/{x}/{y}.${format}?token=${token}`,
            minzoom: header.minZoom,
            maxzoom: header.maxZoom,
        };
    }

    /**
     * Return the TileJSON for the given PMTiles archive
     *
     * @param token - The token to use for the tile URL
     */
    async tilejson(
        token: string,
    ): Promise<Static<typeof TileJSON>> {
        const p = new pmtiles.PMTiles(new S3Source(this.path), CACHE, nativeDecompress);
        const header = await p.getHeader();
        const metadata = await p.getMetadata() as { vector_layers?: Static<typeof TileJSON>['vector_layers'] };
        const source = await this.rasterTileSource(token);

        return {
            tilejson: '3.0.0',
            name: `${this.path}.pmtiles`,
            description: 'Hosted by CloudTAK',
            version: '1.0.0',
            scheme: 'xyz',
            tiles: [source.tileurl],
            minzoom: header.minZoom,
            maxzoom: header.maxZoom,
            bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
            meta: header,
            center: [header.centerLon, header.centerLat, header.centerZoom],
            vector_layers: metadata.vector_layers,
        };
    }

    /**
     * Query the PMTiles archive for features at a given point
     *
     * @param rawQuery - The query string (lng,lat)
     * @param opts - Options for the query
     * @param opts.zoom - The zoom level to query at
     * @param opts.limit - The number of features to return
     */
    async query(
        rawQuery: string,
        opts: {
            zoom?: number;
            limit: number;
        } = {
            limit: 1,
        },
    ): Promise<Static<typeof QueryResponse>> {
        const p = new pmtiles.PMTiles(new S3Source(this.path), CACHE, nativeDecompress);
        const header = await p.getHeader();

        const query: {
            lnglat: number[];
            zoom: number;
            limit: number;
        } = {
            lnglat: [],
            zoom: opts.zoom || header.maxZoom,
            limit: opts.limit,
        };

        const lnglat: number[] = rawQuery
            .split(',')
            .map((comp) => {
                return Number(comp);
            });

        if (lnglat.length !== 2) throw new Err(400, null, 'Invalid LngLat');
        if (isNaN(lnglat[0]) || isNaN(lnglat[1])) throw new Err(400, null, 'Invalid LngLat (Non-Numeric)');
        query.lnglat = lnglat;
        if (isNaN(query.zoom)) throw new Err(400, null, 'Invalid Integer Zoom');
        if (isNaN(query.limit)) throw new Err(400, null, 'Invalid Integer Limit');
        if (query.zoom > header.maxZoom) throw new Err(400, null, 'Above Layer MaxZoom');
        if (query.zoom < header.minZoom) throw new Err(400, null, 'Below Layer MinZoom');

        const { z, x, y } = Tile.fromLngLat(query.lnglat[0], query.lnglat[1], query.zoom);
        const tile = await p.getZxy(z, x, y);

        const meta = { x, y, z };

        if (!tile) {
            return {
                type: 'FeatureCollection',
                query,
                meta,
                features: [],
            };
        } else {
            const fc = await new Promise<Pick<Static<typeof QueryResponse>, 'type' | 'features'>>((resolve, reject) => {
                vtquery([
                    { buffer: tile.data, z, x, y },
                ], query.lnglat, {
                    limit: query.limit,
                }, (err: Error, fc: Pick<Static<typeof QueryResponse>, 'type' | 'features'>) => {
                    if (err) return reject(err);
                    return resolve(fc);
                });
            });

            return { ...fc, query, meta };
        }
    }

    /**
     * Return all features in a given tile
     *
     * @param z - The Z coordinate
     * @param x - The X coordinate
     * @param y - The Y coordinate
     * @param opts - Options for the query
     * @param opts.layer - The layer to return features for
     */
    /**
     * Return all features in a given tile
     *
     * @param z - The Z coordinate
     * @param x - The X coordinate
     * @param y - The Y coordinate
     * @param opts - Options for the query
     * @param opts.layer - The layer to return features for
     */
    async features(
        z: number,
        x: number,
        y: number,
        opts: {
            layer?: string;
            type?: string;
            multi?: boolean;
        } = {},
    ): Promise<Static<typeof FeaturesResponse>> {
        const p = new pmtiles.PMTiles(new S3Source(this.path), CACHE, nativeDecompress);
        const header = await p.getHeader();

        if (z < header.minZoom || z > header.maxZoom) {
            throw new Err(404, null, 'Tile Not Found');
        }

        const tile_result = await p.getZxy(z, x, y);
        if (!tile_result) {
            return {
                type: 'FeatureCollection',
                features: [],
            };
        }

        const features: TileFeature[] = [];

        if (header.tileType === pmtiles.TileType.Mvt) {
            const tile = new VectorTile(new Pbf(tile_result.data));

            const layers = opts.layer ? [opts.layer] : Object.keys(tile.layers);

            for (const layerName of layers) {
                if (!tile.layers[layerName]) continue;
                const layer = tile.layers[layerName];

                for (let i = 0; i < layer.length; i++) {
                    const feature = layer.feature(i);
                    const geojson = feature.toGeoJSON(x, y, z);

                    if (opts.multi === false && geojson.geometry.type.startsWith('Multi')) {
                        const type = geojson.geometry.type.replace('Multi', '');
                        const coordinates = (geojson.geometry as { coordinates: unknown[][] }).coordinates;

                        for (const coord of coordinates) {
                            const feat: TileFeature = {
                                type: 'Feature',
                                properties: geojson.properties as Record<string, unknown>,
                                geometry: {
                                    type: type,
                                    coordinates: coord,
                                },
                            };
                            if (geojson.id) feat.id = geojson.id;

                            if (opts.type && feat.geometry.type !== opts.type) continue;
                            features.push(feat);
                        }
                    } else {
                        if (opts.type && geojson.geometry.type !== opts.type) continue;
                        features.push(geojson as TileFeature);
                    }
                }
            }
        } else {
            throw new Err(400, null, 'Tile is not MVT');
        }

        return {
            type: 'FeatureCollection',
            features: features,
        };
    }

    /**
     * Return all features in a given bbox
     *
     * @param bbox - The BBOX to query
     * @param opts - Options for the query
     * @param opts.layer - The layer to return features for
     * @param opts.zoom - The zoom level to query at (default: maxzoom)
     */
    async featuresByBounds(
        bbox: number[],
        opts: {
            layer?: string;
            zoom?: number;
            type?: string;
            multi?: boolean;
        } = {},
    ): Promise<Static<typeof FeaturesResponse>> {
        const p = new pmtiles.PMTiles(new S3Source(this.path), CACHE, nativeDecompress);
        const header = await p.getHeader();

        const zoom = opts.zoom || header.maxZoom;
        if (zoom > header.maxZoom) throw new Err(400, null, 'Above Layer MaxZoom');
        if (zoom < header.minZoom) throw new Err(400, null, 'Below Layer MinZoom');

        const geom: GeoJSON.Geometry = {
            type: 'Polygon',
            coordinates: [[
                [bbox[0], bbox[1]],
                [bbox[2], bbox[1]],
                [bbox[2], bbox[3]],
                [bbox[0], bbox[3]],
                [bbox[0], bbox[1]],
            ]],
        };

        const tiles = tileCover.tiles(geom, {
            min_zoom: zoom,
            max_zoom: zoom,
        });

        if (header.tileType !== pmtiles.TileType.Mvt) {
            throw new Err(400, null, 'Tile is not MVT');
        }

        const { results } = await PromisePool
            .withConcurrency(10)
            .for(tiles)
            .process(async ([x, y, z]) => {
                const tile_result = await p.getZxy(z, x, y);
                if (!tile_result) return [];

                const features: TileFeature[] = [];

                const tile = new VectorTile(new Pbf(tile_result.data));

                const layers = opts.layer ? [opts.layer] : Object.keys(tile.layers);

                for (const layerName of layers) {
                    if (!tile.layers[layerName]) continue;
                    const layer = tile.layers[layerName];

                    for (let i = 0; i < layer.length; i++) {
                        const feature = layer.feature(i);
                        const geojson = feature.toGeoJSON(x, y, z);

                        if (opts.multi === false && geojson.geometry.type.startsWith('Multi')) {
                            const type = geojson.geometry.type.replace('Multi', '');
                            const coordinates = (geojson.geometry as { coordinates: unknown[][] }).coordinates;

                            for (const coord of coordinates) {
                                const feat: TileFeature = {
                                    type: 'Feature',
                                    properties: geojson.properties as Record<string, unknown>,
                                    geometry: {
                                        type: type,
                                        coordinates: coord,
                                    },
                                };
                                if (geojson.id) feat.id = geojson.id;

                                if (opts.type && feat.geometry.type !== opts.type) continue;
                                features.push(feat);
                            }
                        } else {
                            if (opts.type && geojson.geometry.type !== opts.type) continue;
                            features.push(geojson as TileFeature);
                        }
                    }
                }

                return features;
            });

        const features: TileFeature[] = [];
        for (const result of results) {
            features.push(...result);
        }

        return {
            type: 'FeatureCollection',
            features: features,
        };
    }

    /**
     * Return a tile for the given ZXY coordinates
     *
     * @param res - The Express response object
     * @param z - The Z coordinate
     * @param x - The X coordinate
     * @param y - The Y coordinate
     * @param ext - The extension of the tile
     */
    async tile(
        res: Response,
        z: number,
        x: number,
        y: number,
        ext: string,
    ): Promise<void> {
        const p = new pmtiles.PMTiles(new S3Source(this.path), CACHE, nativeDecompress);
        const header = await p.getHeader();

        if (z < header.minZoom || z > header.maxZoom) {
            throw new Err(404, null, 'Tile Not Found');
        }

        for (const pair of [
            [pmtiles.TileType.Mvt, 'mvt'],
            [pmtiles.TileType.Png, 'png'],
            [pmtiles.TileType.Jpeg, 'jpg'],
            [pmtiles.TileType.Webp, 'webp'],
            [pmtiles.TileType.Avif, 'avif'],
        ]) {
            if (header.tileType === pair[0] && ext !== pair[1]) {
                if (header.tileType == pmtiles.TileType.Mvt && ext === 'pbf') {
                    // allow this for now. Eventually we will delete this in favor of .mvt
                    continue;
                }

                throw new Err(400, null, 'Bad request: archive has type .' + pair[1]);
            }
        }

        const tile_result = await p.getZxy(z, x, y);

        if (tile_result) {
            switch (header.tileType) {
                case pmtiles.TileType.Mvt:
                    // part of the list of Cloudfront compressible types.
                    res.set('Content-Type', 'application/x-protobuf');
                    break;
                case pmtiles.TileType.Png:
                    res.set('Content-Type', 'image/png');
                    break;
                case pmtiles.TileType.Jpeg:
                    res.set('Content-Type', 'image/jpeg');
                    break;
                case pmtiles.TileType.Webp:
                    res.set('Content-Type', 'image/webp');
                    break;
            }

            const data = tile_result.data;
            const buffer = Buffer.from(data);
            const isGzip = buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;

            res.set('Cache-Control', tile_result.cacheControl || 'private, max-age=86400');
            res.set('ETag', tile_result.etag || `"${createHash('sha256').update(buffer).digest('hex')}"`);

            // We need to force API Gateway to interpret the Lambda response as binary
            // without depending on clients sending matching Accept: headers in the request.
            if (process.env.StackName) {
                res.set('Content-Encoding', 'gzip');
                if (header.tileType === pmtiles.TileType.Mvt) {
                    res.set('Content-Type', 'application/x-protobuf');
                }

                if (isGzip) {
                    res.send(buffer);
                } else {
                    const compressed_data = zlib.gzipSync(buffer);
                    res.send(compressed_data);
                }
            } else {
                if (isGzip) {
                    res.set('Content-Encoding', 'gzip');
                }
                res.send(buffer);
            }
        } else {
            res.status(204).send('');
        }
    }
}
