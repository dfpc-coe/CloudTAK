import { bbox } from '@turf/bbox';
import jwt from 'jsonwebtoken';
import { Static } from '@sinclair/typebox';
import Err from '@openaddresses/batch-error';
import { isSafeUrl, fetch as safeFetch } from '@tak-ps/node-safeurl';
import * as Default from './constants.js';
import type ConfigStateless from '../config.js';
import { TileJSON } from '../../common/types.js';
import { BasemapProtocol } from './interface-basemap.js';
import { EsriBase, EsriProxyLayer } from './esri.js';
import { applyTileArgs } from './tile-args.js';
import type { TileArgs } from './tile-args.js';

export function isEsriLayerURL(url: string): boolean {
    return !!(
        String(url).match(/\/FeatureServer\/\d+$/)
        || String(url).match(/\/MapServer\/\d+$/)
        || String(url).match(/\/ImageServer$/)
    );
}

/** A tile URL on the configured PMTiles origin when its host is the PMTiles host, otherwise null */
export function hostedTileURL(url: string, pmtilesUrl: string): string | null {
    const pmtiles = new URL(pmtilesUrl);

    let hostname: string;
    try {
        hostname = new URL(url).hostname;
    } catch {
        return null;
    }

    if (hostname !== pmtiles.hostname) return null;

    const authority = url.match(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i);
    if (!authority) return null;

    return pmtiles.origin + url.slice(authority[0].length);
}

/**
 * Resolve a Basemap's TileJSON. `token` is interpolated into tile URLs; omit
 * it for a token-free document the client can persist. `upstreamToken`
 * authenticates metadata fetches against the hosted PMTiles server.
 */
export async function basemapTileJSON(
    config: ConfigStateless,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    basemap: any,
    opts: {
        token?: string;
        upstreamToken: string;
    },
): Promise<Static<typeof TileJSON>> {
    const pmtiles = new URL(config.PMTILES_URL || 'http://localhost:5001');
    const pmtilesHost = pmtiles.hostname;
    const hostedURL = hostedTileURL(basemap.url, pmtiles.href);
    const hosted = hostedURL !== null;

    let tileURL = applyTileArgs(hostedURL ?? `${config.BASEMAP_TILES_URL}/${basemap.id}/tiles/{z}/{x}/{y}`, basemap.args);
    if (opts.token) tileURL = tileURL + `${tileURL.includes('?') ? '&' : '?'}token=${opts.token}`;

    const esriMetadataURL = basemap.tilejson || basemap.url;

    if (isEsriLayerURL(esriMetadataURL)) {
        const base = new EsriBase(new URL(esriMetadataURL));
        const layer = new EsriProxyLayer(base);
        const metadata = await layer.tilejson();

        return BasemapProtocol.json({
            ...basemap,
            ...metadata,
            type: basemap.type,
            minzoom: basemap.minzoom ?? metadata.minzoom,
            maxzoom: basemap.maxzoom ?? metadata.maxzoom,
            bounds: basemap.bounds ? bbox(basemap.bounds) : metadata.bounds,
            center: basemap.center ?? metadata.center,
            url: tileURL,
        });
    }

    if (basemap.tilejson && (basemap.tilejson.startsWith('http://') || basemap.tilejson.startsWith('https://'))) {
        const url = new URL(applyTileArgs(basemap.tilejson, basemap.args));

        if (url.hostname === pmtilesHost) {
            url.protocol = pmtiles.protocol;
            url.port = pmtiles.port;
            url.username = '';
            url.password = '';
            url.searchParams.set('token', opts.upstreamToken);
        } else {
            if (!config.nosafeurl) {
                const { safe, reason } = await isSafeUrl(basemap.tilejson);
                if (!safe) throw new Err(400, null, `Blocked URL: ${reason}`);
            }
        }

        const tj = await safeFetch(url, {
            safeUrl: url.hostname !== pmtilesHost && !config.nosafeurl,
            maxBytes: Default.ExternalResponseBytes,
        });

        if (!tj.ok) {
            throw new Err(400, null, 'Unable to fetch TileJSON from source URL');
        }

        const json = await tj.json() as Static<typeof TileJSON>;

        return {
            ...json,
            type: basemap.type,
        };
    } else if (hosted) {
        // Hosted PMTiles basemap without a stored tilejson URL.
        // Reconstruct the TileJSON endpoint using the known PMTiles host and the
        // path up to (but not including) the tile-coordinate template segment.
        const parsedUrl = new URL(basemap.url);
        const tilejsonUrl = new URL(config.PMTILES_URL);
        // URL.pathname percent-encodes the `{z}/{x}/{y}` template braces to
        // `%7B`/`%7D`, so decode before stripping the tile-coordinate segment.
        tilejsonUrl.pathname = decodeURIComponent(parsedUrl.pathname).replace(/\/tiles\/\{[^}]+\}.*$/, '');
        for (const [key, value] of Object.entries((basemap.args ?? {}) as TileArgs)) {
            for (const v of Array.isArray(value) ? value : [value]) tilejsonUrl.searchParams.append(key, v);
        }
        tilejsonUrl.searchParams.set('token', opts.upstreamToken);

        const tj = await safeFetch(tilejsonUrl, {
            safeUrl: false,
            maxBytes: Default.ExternalResponseBytes,
        });
        if (!tj.ok) {
            throw new Err(400, null, 'Unable to fetch TileJSON from hosted basemap');
        }
        const tjJson = await tj.json() as Static<typeof TileJSON>;

        return {
            ...tjJson,
            type: basemap.type,
            tiles: [tileURL],
        };
    } else {
        return BasemapProtocol.json({
            ...basemap,
            bounds: basemap.bounds ? bbox(basemap.bounds) : undefined,
            center: basemap.center ?? undefined,
            url: tileURL,
        });
    }
}

/** TileJSON for a hosted PMTiles asset; tile URLs carry a file-scoped signed token */
export async function profileAssetTileJSON(
    config: ConfigStateless,
    opts: {
        email: string;
        owner: string;
        asset: string;
    },
): Promise<Static<typeof TileJSON>> {
    const token = jwt.sign({
        access: 'profile',
        email: opts.email,
        file: `${opts.owner}/${opts.asset}`,
    }, config.SigningSecret);

    const url = new URL(`${config.PMTILES_URL}/tiles/profile/${opts.owner}/${opts.asset}`);
    url.searchParams.append('token', token);

    const tilejson = await safeFetch(url, {
        safeUrlAllow: [config.PMTILES_URL],
        maxBytes: Default.ExternalResponseBytes,
    });
    if (!tilejson.ok) {
        throw new Err(tilejson.status, null, `Failed to retrieve TileJSON: ${await tilejson.text()}`);
    }

    return await tilejson.json() as Static<typeof TileJSON>;
}
