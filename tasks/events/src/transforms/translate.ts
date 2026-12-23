import path from 'node:path';
import type { Message, LocalMessage, Transform, ConvertResponse } from '../types.ts';
import { run, gdalFormat } from '../utils.ts';

const MAX_ZOOM = 22;
const MAX_RESOLUTION_DEGREES = 360 / (Math.pow(2, MAX_ZOOM) * 256);
const EQUATOR_METERS_PER_DEGREE = 111320;

const MERCATOR_MAX = 20037508.342789244;
const MERCATOR_MAX_LATITUDE = 85.0511287798066;
const MERCATOR_ZOOM0_RESOLUTION = 2 * MERCATOR_MAX / 256;

const PDF_BASE_DPI = 300;
const PDF_MAX_PIXELS = 160_000_000;

function mercator(lng: number, lat: number): [number, number] {
    const clamped = Math.max(-MERCATOR_MAX_LATITUDE, Math.min(MERCATOR_MAX_LATITUDE, lat));

    return [
        lng * MERCATOR_MAX / 180,
        Math.log(Math.tan((90 + clamped) * Math.PI / 360)) * MERCATOR_MAX / Math.PI,
    ];
}

/**
 * Pick the DPI at which a rendered PDF page lands on a web mercator zoom
 * level, so no rendered pixels are discarded or interpolated when tiling
 *
 * @param gdalinfo `gdal raster info` JSON of the PDF opened at PDF_BASE_DPI
 * @returns DPI to render the PDF at
 */
export function pdfDPI(gdalinfo: {
    size?: number[];
    wgs84Extent?: { coordinates?: number[][][] };
}): number {
    const [width, height] = gdalinfo.size ?? [];
    if (!width || !height) return PDF_BASE_DPI;

    let dpi = PDF_BASE_DPI;

    const ring = gdalinfo.wgs84Extent?.coordinates?.[0];
    if (ring && ring.length >= 4) {
        const ul = mercator(ring[0][0], ring[0][1]);
        const lr = mercator(ring[2][0], ring[2][1]);

        const resolution = Math.hypot(lr[0] - ul[0], lr[1] - ul[1]) / Math.hypot(width, height);

        if (Number.isFinite(resolution) && resolution > 0) {
            const zoom = Math.max(0, Math.min(MAX_ZOOM, Math.round(Math.log2(MERCATOR_ZOOM0_RESOLUTION / resolution))));

            dpi = PDF_BASE_DPI * resolution / (MERCATOR_ZOOM0_RESOLUTION / Math.pow(2, zoom));
        }
    }

    const pixels = width * height * Math.pow(dpi / PDF_BASE_DPI, 2);
    if (pixels > PDF_MAX_PIXELS) {
        dpi = dpi * Math.sqrt(PDF_MAX_PIXELS / pixels);
    }

    return dpi;
}

export default class GDALTranslate implements Transform {
    static register() {
        return {
            inputs: ['.pdf', '.tif', '.tiff'],
        };
    }

    msg: Message;
    local: LocalMessage;

    constructor(
        msg: Message,
        local: LocalMessage,
    ) {
        this.msg = msg;
        this.local = local;
    }

    async convert(): Promise<ConvertResponse> {
        const input = path.resolve(this.local.tmpdir, this.local.raw);
        const output = path.resolve(this.local.tmpdir, path.parse(this.local.raw).name + '.mbtiles');

        const format = gdalFormat(input);
        const isPDF = format === 'PDF';

        const env: Record<string, string> = {
            ...process.env as Record<string, string>,
            GDAL_NUM_THREADS: 'ALL_CPUS',
            GDAL_CACHEMAX: '512',
        };

        if (isPDF) {
            env['GDAL_PDF_DPI'] = String(PDF_BASE_DPI);
        }

        // Downsample excessively high-resolution rasters before tiling.
        // MBTiles raster zoom is derived from pixel resolution — there is no
        // creation option to cap it, so we warp down to zoom-22-equivalent
        // resolution (~0.0000134 degrees ≈ ~1.49 m at the equator) first.
        let convertInput = input;

        let gdalinfo;
        try {
            // Run gdal raster info WITHOUT SRC_METHOD=NO_GEOTRANSFORM to detect
            // whether the file actually contains geospatial information
            const info = run('gdal', [
                'raster', 'info', '--input-format', format, '--format=json', input,
            ], { env });
            gdalinfo = JSON.parse(info);

            // Validate that PDF contains geospatial information (GeoPDF vs regular PDF)
            if (isPDF) {
                const geoTransform = gdalinfo.geoTransform;
                const hasGeoTransform = Array.isArray(geoTransform) && geoTransform.length === 6;
                const hasGCPs = Array.isArray(gdalinfo.gcps) && gdalinfo.gcps.length > 0;

                if (!hasGeoTransform && !hasGCPs) {
                    throw new Error(
                        'The uploaded PDF does not contain geospatial information. '
                        + 'Please upload a GeoPDF file with embedded georeferencing data '
                        + '(coordinate system, geo transform, or ground control points).',
                    );
                }
            }
        } catch (err) {
            if (err instanceof Error && err.message.includes('geospatial information')) {
                throw err;
            }
            // For non-PDF rasters, continue without zoom clamping
            console.error(`warn - gdal raster info failed for ${input}:`, err instanceof Error ? err.message : String(err));
        }

        if (isPDF) {
            // Reading a PDF in chunks re-renders the page for every chunk,
            // so render it once in a single swath and tile from the result
            const rendered = path.resolve(this.local.tmpdir, path.parse(this.local.raw).name + '-rendered.tif');

            run('gdal', [
                'raster', 'convert',
                '--overwrite',
                '--input-format', format,
                input, rendered,
            ], {
                env: {
                    ...env,
                    GDAL_PDF_DPI: String(gdalinfo ? pdfDPI(gdalinfo) : PDF_BASE_DPI),
                    GDAL_SWATH_SIZE: '2147483647',
                },
            });

            convertInput = rendered;
        }

        try {
            if (gdalinfo && !isPDF) {
                const geoTransform = gdalinfo.geoTransform;
                if (
                    Array.isArray(geoTransform)
                    && typeof geoTransform[1] === 'number'
                    && typeof geoTransform[5] === 'number'
                ) {
                    const pixelWidth = Math.abs(geoTransform[1]);
                    const pixelHeight = Math.abs(geoTransform[5]);
                    const minRes = Math.min(pixelWidth, pixelHeight);

                    if (minRes > 0) {
                        let resDegrees = minRes;
                        let maxRes = MAX_RESOLUTION_DEGREES;
                        const srs: string | undefined = gdalinfo.coordinateSystem?.wkt;
                        if (srs && /(^|[[,])PROJ(?:CRS|CS)\[/i.test(srs)) {
                            resDegrees = minRes / 111320;
                            maxRes = MAX_RESOLUTION_DEGREES * EQUATOR_METERS_PER_DEGREE;
                        }

                        // zoom = log2(360 / (resDegrees * 256))
                        const zoom = Math.ceil(Math.log2(360 / (resDegrees * 256)));
                        if (zoom > MAX_ZOOM) {
                            const warped = path.resolve(this.local.tmpdir, path.parse(this.local.raw).name + '-warped.tif');
                            run('gdal', [
                                'raster', 'reproject',
                                '--resolution', `${maxRes},${maxRes}`,
                                '--resampling', 'cubic',
                                '--overwrite',
                                '--input-format', format,
                                input, warped,
                            ], { env });

                            convertInput = warped;
                        }
                    }
                }
            }
        } catch (err) {
            // If zoom clamping fails, continue without it
            console.error(`warn - zoom clamping failed for ${input}:`, err instanceof Error ? err.message : String(err));
        }

        run('gdal', [
            'raster', 'convert',
            '--overwrite',
            ...(isPDF ? ['--co', 'TILE_FORMAT=WEBP'] : []),
            '--input-format', convertInput === input ? format : 'GTiff',
            convertInput, output,
        ], { env });

        run('gdal', [
            'raster', 'overview', 'add',
            '--resampling', 'cubic',
            '--levels', '2,4,8,16,32,64,128,256',
            output,
        ], { env });

        return {
            asset: output,
        };
    }
}
