import type { Map as MapLibreMap, RequestTransformFunction } from 'maplibre-gl';

let refreshing = false;

// MapLibre builds tile requests synchronously inside refreshTiles()
export const tileRefreshTransform: RequestTransformFunction = (url, resourceType) => {
    if (refreshing && resourceType === 'Tile') return { url, cache: 'reload' };
    return { url };
};

/** Reload every tile of a source from the network, bypassing the HTTP cache */
export function refreshSourceTiles(map: MapLibreMap, sourceId: string): void {
    if (!map.getSource(sourceId)) return;

    refreshing = true;
    try {
        map.refreshTiles(sourceId);
    } finally {
        refreshing = false;
    }
}
