import type { Message, Asset, OverlayList } from './types.ts';
import jwt from 'jsonwebtoken';
import { fetch } from '@tak-ps/node-safeurl';

export async function createImportResult(
    msg: Message,
    result: {
        name: string;
        type: 'Feature' | 'Asset' | 'Iconset' | 'Basemap';
        type_id: string;
    },
) {
    // Only imports have the create result endpoint - if we are running the task for something else
    // we can ignore this call
    if (!msg.job || !msg.job.id) return;

    try {
        const res = await fetch(new URL(`/api/import/${msg.job.id}/result`, msg.api), {
            safeUrlAllow: [msg.api],
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${jwt.sign({ access: 'user', email: msg.job.username }, msg.secret)}`,
            },
            body: JSON.stringify(result),
        });

        if (!res.ok) {
            console.error(`Failed to create import result: ${await res.text()}`);
        }
    } catch (err) {
        console.error('Failed to create import result:', err);
    }
}

/** Nest an imported Data Sync file under the user's overlay for that mission */
export async function createMissionOverlay(
    msg: Message,
    asset: Asset,
) {
    if (msg.job.source !== 'Mission') return;

    const config = msg.job.config as { mission?: unknown } | null;
    if (!config || typeof config.mission !== 'string') return;
    if (!asset.artifacts.some(a => a.ext === '.pmtiles')) return;

    const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${jwt.sign({ access: 'user', email: msg.job.username }, msg.secret)}`,
    };

    try {
        const listUrl = new URL(`/api/profile/overlay`, msg.api);
        listUrl.searchParams.append('mode', 'mission');
        listUrl.searchParams.append('mode_id', config.mission);

        const listRes = await fetch(listUrl, { safeUrlAllow: [msg.api], headers });
        if (!listRes.ok) throw new Error(await listRes.text());

        const parent = (await listRes.json() as OverlayList).items
            .find(overlay => overlay.mode === 'mission' && overlay.mode_id === config.mission);

        if (!parent) {
            console.log(`Import: ${msg.job.id} - no overlay for mission ${config.mission}, skipping overlay creation`);
            return;
        }

        const url = `/api/profile/asset/${encodeURIComponent(asset.id)}.pmtiles/tile`;

        const tileRes = await fetch(new URL(url, msg.api), { safeUrlAllow: [msg.api], headers });
        if (!tileRes.ok) throw new Error(await tileRes.text());

        const tilejson = await tileRes.json() as { tiles?: string[] };
        if (!tilejson.tiles || !tilejson.tiles.length) throw new Error('Malformed PMTiles metadata response');

        const res = await fetch(new URL(`/api/profile/overlay`, msg.api), {
            safeUrlAllow: [msg.api],
            method: 'POST',
            headers,
            body: JSON.stringify({
                url,
                name: asset.name,
                mode: 'profile',
                mode_id: asset.name,
                iconset: asset.iconset,
                type: new URL(tilejson.tiles[0]).pathname.endsWith('.mvt') ? 'vector' : 'raster',
                parent: parent.id,
            }),
        });

        if (!res.ok) throw new Error(await res.text());
    } catch (err) {
        console.error(`Import: ${msg.job.id} - Failed to create mission overlay:`, err);
    }
}
