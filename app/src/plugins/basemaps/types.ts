import type { StyleLayerDef } from '../../components/ETL/Styling/types.ts';
import type { Basemap, BasemapList } from '../../types.ts';
import type { paths } from '@cloudtak/api-types';
import { isSlopeURL } from './slope.ts';
import { isCompositeURL } from './composite.ts';
import {
    IconDatabase,
    IconFileImport,
    IconFileUpload,
    IconGridDots,
    IconLayersIntersect,
    IconMap,
    IconMountain,
    IconPhoto,
    IconVector,
} from '@tabler/icons-vue';

export interface BasemapImportRequest {
    type: BasemapSourceType;
    url: string;
    auth?: {
        username?: string;
        password?: string;
        referer?: string;
        expiration?: number;
    };
}

export interface EditingBasemap {
    name: string;
    url: string;
    type: 'raster' | 'raster-dem' | 'vector';
    minzoom: number;
    maxzoom: number;
    tilesize: number;
    attribution: string;
    sharing_enabled: boolean;
    format: 'png' | 'jpeg' | 'mvt' | 'webp';
    bounds: number[];
    center: number[];
    collection: string;
    title: string;
    overlay: boolean;
    hidden: boolean;
    frequency: number | null;
    snapping_enabled: boolean;
    snapping_layer: string;
    styles: StyleLayerDef[];
    tilejson: string;
    encoding: 'mapbox' | 'terrarium' | null;
    /** Query params appended to every tile request, e.g. slope classes */
    args: Record<string, string | string[]>;
    /** Unsaved Iconset returned by an import, created alongside the basemap */
    iconset: BasemapImportIconset | null;
}

export interface VectorLayerFieldMap {
    [key: string]: unknown;
}

export interface VectorLayerDescriptor {
    id?: string;
    fields?: VectorLayerFieldMap;
}

export type BasemapImport = Omit<paths['/api/basemap']['put']['responses']['200']['content']['application/json'], 'bounds' | 'vector_layers'> & {
    bounds?: number[];
    vector_layers?: VectorLayerDescriptor[];
    tilesize?: number;
};

export type BasemapImportIconset = NonNullable<BasemapImport['iconset']>;

export type BasemapSourceType = 'zxy' | 'imageserver' | 'mapserver' | 'featureserver' | 'tilejson' | 'upload' | 'hosted' | 'slope' | 'composite';

export const BasemapTypeConfig: Record<BasemapSourceType, {
    label: string;
    description: string;
    icon: object;
    urlLabel: string;
    urlDescription: string;
    urlPlaceholder: string;
    urlTokens: Array<{ value: string; tooltip: string }>;
    /** The source dictates the tile type, so the form must not offer a Type field */
    fixedType?: boolean;
    /** Shown with a Beta badge wherever the type is offered */
    beta?: boolean;
    defaults: Pick<EditingBasemap, 'type' | 'format' | 'minzoom' | 'maxzoom' | 'tilesize'>;
}> = {
    zxy: {
        label: 'ZXY',
        description: 'Configure a standard XYZ tile template.',
        icon: IconGridDots,
        urlLabel: 'Tile URL Template',
        urlDescription: 'Provide a standard XYZ template using zoom, x, and y variables.',
        urlPlaceholder: 'https://example.com/tiles/{$z}/{$x}/{$y}.png',
        urlTokens: [
            { value: '{$z}', tooltip: 'Insert Zoom Variable' },
            { value: '{$x}', tooltip: 'Insert X Variable' },
            { value: '{$y}', tooltip: 'Insert Y Variable' },
            { value: '{$q}', tooltip: 'Insert Quadkey Variable' },
        ],
        defaults: {
            type: 'raster',
            format: 'png',
            minzoom: 0,
            maxzoom: 16,
            tilesize: 256,
        },
    },
    imageserver: {
        label: 'ImageServer',
        description: 'Use an ArcGIS ImageServer service endpoint.',
        icon: IconPhoto,
        urlLabel: 'Service URL',
        urlDescription: 'Provide the ArcGIS ImageServer endpoint for this basemap.',
        urlPlaceholder: 'https://example.com/arcgis/rest/services/WorldImagery/ImageServer',
        urlTokens: [],
        fixedType: true,
        defaults: {
            type: 'raster',
            format: 'png',
            minzoom: 0,
            maxzoom: 20,
            tilesize: 256,
        },
    },
    mapserver: {
        label: 'MapServer',
        description: 'Use an ArcGIS MapServer layer endpoint.',
        icon: IconMap,
        urlLabel: 'Service URL',
        urlDescription: 'Provide the ArcGIS MapServer layer URL, including the layer id.',
        urlPlaceholder: 'https://example.com/arcgis/rest/services/WorldTopo/MapServer/1',
        urlTokens: [],
        fixedType: true,
        defaults: {
            type: 'vector',
            format: 'mvt',
            minzoom: 0,
            maxzoom: 20,
            tilesize: 256,
        },
    },
    featureserver: {
        label: 'FeatureServer',
        description: 'Use an ArcGIS FeatureServer layer endpoint.',
        icon: IconVector,
        urlLabel: 'Service URL',
        urlDescription: 'Provide the ArcGIS FeatureServer layer URL, including the layer id.',
        urlPlaceholder: 'https://example.com/arcgis/rest/services/Parcels/FeatureServer/1',
        urlTokens: [],
        fixedType: true,
        defaults: {
            type: 'vector',
            format: 'mvt',
            minzoom: 0,
            maxzoom: 20,
            tilesize: 256,
        },
    },
    tilejson: {
        label: 'TileJSON / StyleJSON / WMTS Import',
        description: 'Fetch defaults from a TileJSON, MapLibre StyleJSON or WMTS capabilities URL.',
        icon: IconFileImport,
        urlLabel: 'TileJSON, StyleJSON or WMTS Capabilities URL',
        urlDescription: 'Provide a TileJSON document, MapLibre StyleJSON document or WMTS GetCapabilities URL to prefill the basemap form. A StyleJSON imports the layers and sprite of its vector source. Add ?layer=<identifier> to a WMTS URL to pick a layer.',
        urlPlaceholder: 'https://example.com/tilejson.json',
        urlTokens: [],
        defaults: {
            type: 'raster',
            format: 'png',
            minzoom: 0,
            maxzoom: 16,
            tilesize: 256,
        },
    },
    upload: {
        label: 'TAK XML Upload',
        description: 'Import basemap settings from an existing TAK XML file.',
        icon: IconFileUpload,
        urlLabel: 'Tile Url',
        urlDescription: 'The tile endpoint or service URL for this basemap',
        urlPlaceholder: 'https://example.com/tiles/{$z}/{$x}/{$y}.png',
        urlTokens: [],
        defaults: {
            type: 'raster',
            format: 'png',
            minzoom: 0,
            maxzoom: 16,
            tilesize: 256,
        },
    },
    hosted: {
        label: 'Hosted Tileset',
        description: 'Select from hosted PMTiles tilesets on this server.',
        icon: IconDatabase,
        urlLabel: 'TileJSON URL',
        urlDescription: 'The hosted tileset TileJSON endpoint.',
        urlPlaceholder: '',
        urlTokens: [],
        defaults: {
            type: 'raster',
            format: 'png',
            minzoom: 0,
            maxzoom: 16,
            tilesize: 256,
        },
    },
    slope: {
        label: 'Slope Angle',
        description: 'Shade slope angle classes rendered from an existing terrain (raster-dem) basemap.',
        icon: IconMountain,
        urlLabel: 'Slope Tile URL',
        urlDescription: 'Generated from the selected terrain basemap and slope classes.',
        urlPlaceholder: '',
        urlTokens: [],
        fixedType: true,
        beta: true,
        defaults: {
            type: 'raster',
            format: 'png',
            minzoom: 0,
            maxzoom: 16,
            tilesize: 256,
        },
    },
    composite: {
        label: 'Composite',
        description: 'Flatten an ordered stack of raster basemaps into a single tile set with blend modes.',
        icon: IconLayersIntersect,
        urlLabel: 'Composite Tile URL',
        urlDescription: 'Generated from the configured layer stack.',
        urlPlaceholder: '',
        urlTokens: [],
        fixedType: true,
        beta: true,
        defaults: {
            type: 'raster',
            format: 'png',
            minzoom: 0,
            maxzoom: 16,
            tilesize: 256,
        },
    },
};

export function inferBasemapType(url?: string | null): BasemapSourceType | null {
    if (!url) return null;
    if (isSlopeURL(url)) return 'slope';
    if (isCompositeURL(url)) return 'composite';
    if (url.includes('{$q}')) return 'zxy';
    if (url.match(/\/FeatureServer\/\d+$/)) return 'featureserver';
    if (url.match(/\/MapServer\/\d+$/)) return 'mapserver';
    if (url.endsWith('/ImageServer')) return 'imageserver';
    if (url.includes('{$z}') && url.includes('{$x}') && url.includes('{$y}')) return 'zxy';
    return null;
}

export function normalizeEditing(data: Basemap | BasemapImport | BasemapListItem): EditingBasemap {
    // Handle both tiles (array) and url (string) for backwards compatibility
    let url = '';
    if ('tiles' in data && Array.isArray(data.tiles) && data.tiles.length > 0) {
        url = data.tiles[0];
    } else if ('url' in data && data.url) {
        url = data.url;
    }

    const rawType = 'type' in data ? data.type : undefined;
    const rawFormat = 'format' in data ? data.format : undefined;

    return {
        name: data.name ?? '',
        url: url,
        type: (rawType === 'raster' || rawType === 'raster-dem' || rawType === 'vector') ? rawType : 'raster',
        minzoom: data.minzoom ?? 0,
        maxzoom: data.maxzoom ?? 16,
        tilesize: ('tileSize' in data ? data.tileSize : ('tilesize' in data ? data.tilesize : undefined)) ?? 256,
        attribution: ('attribution' in data ? data.attribution : undefined) ?? '',
        sharing_enabled: ('sharing_enabled' in data ? data.sharing_enabled : undefined) ?? true,
        format: (rawFormat === 'png' || rawFormat === 'jpeg' || rawFormat === 'mvt' || rawFormat === 'webp') ? rawFormat : 'png',
        bounds: ('bounds' in data && Array.isArray(data.bounds) ? data.bounds : null) ?? [-180, -90, 180, 90],
        // TileJSON 3.0.0 centers are [lon, lat, zoom] - the zoom element is optional
        center: ('center' in data && Array.isArray(data.center) && data.center.length >= 2 ? data.center.slice(0, 3) : null) ?? [0, 0],
        collection: ('collection' in data ? data.collection : undefined) ?? '',
        title: ('title' in data ? data.title : undefined) ?? '{{callsign}}',
        overlay: ('overlay' in data ? data.overlay : undefined) ?? false,
        hidden: ('hidden' in data ? data.hidden : undefined) ?? false,
        frequency: ('frequency' in data ? data.frequency : undefined) ?? null,
        snapping_enabled: ('snapping_enabled' in data ? data.snapping_enabled : undefined) ?? false,
        snapping_layer: ('snapping_layer' in data ? data.snapping_layer : undefined) ?? '',
        styles: ('styles' in data && Array.isArray(data.styles) ? data.styles as StyleLayerDef[] : null)
            ?? ('style' in data && Array.isArray(data.style?.layers) ? data.style.layers as StyleLayerDef[] : null)
            ?? [],
        tilejson: (() => { const v = String(('tilejson' in data ? data.tilejson : undefined) ?? ''); return (v.startsWith('http://') || v.startsWith('https://')) ? v : ''; })(),
        encoding: ('encoding' in data ? (data.encoding === 'mapbox' || data.encoding === 'terrarium' ? data.encoding : null) : null) ?? null,
        args: ('args' in data && data.args && typeof data.args === 'object') ? { ...data.args } : {},
        iconset: ('iconset' in data && data.iconset && typeof data.iconset === 'object') ? data.iconset : null,
    };
}

export type BasemapListItem = Partial<BasemapList['items'][0]>;