import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';

/** GDAL drivers that dereference other files, URLs or databases named by their input */
const GDAL_SKIP = [
    'VRT', 'OGR_VRT', 'DERIVED', 'GTI', 'GDALG',
    'HTTP', 'WCS', 'WMS', 'WMTS', 'WFS', 'OAPIF', 'OGCAPI', 'CSW',
    'STACTA', 'STACIT', 'PLMOSAIC', 'PLSCENES', 'EEDA', 'EEDAI', 'DAAS',
    'NGW', 'Carto', 'AmigoCloud', 'Elasticsearch',
    'PostgreSQL', 'PostGISRaster', 'MySQL', 'MSSQLSpatial', 'ODBC', 'PGeo', 'ADBC',
];

const SAFE_ENV: Record<string, string> = {
    GDAL_SKIP: GDAL_SKIP.join(','),
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS: `.${randomUUID()}`,
};

const GDAL_FORMATS: Record<string, string> = {
    '.shp': 'ESRI Shapefile',
    '.gdb': 'OpenFileGDB',
    '.pdf': 'PDF',
    '.tif': 'GTiff',
    '.tiff': 'GTiff',
};

/**
 * Resolve the GDAL driver an uploaded file must be opened with, so GDAL
 * never picks a driver from the file's content
 *
 * @param file Path or name of the file
 * @returns GDAL driver short name
 */
export function gdalFormat(file: string): string {
    const format = GDAL_FORMATS[path.extname(file).toLowerCase()];
    if (!format) throw new Error(`Unsupported GDAL input: '${path.basename(file)}'`);
    return format;
}

/**
 * Run a command synchronously, surfacing the child's stderr, exit code and
 * signal on failure - execFileSync attaches them to the thrown error but its
 * default message includes none of them
 *
 * @param command Executable to run
 * @param args Arguments to pass to the executable
 * @param opts Options passed through to execFileSync
 * @returns The command's stdout
 */
export function run(
    command: string,
    args: string[],
    opts: cp.ExecFileSyncOptions = {},
): string {
    try {
        return cp.execFileSync(command, args, {
            maxBuffer: 100 * 1024 * 1024,
            ...opts,
            env: { ...process.env, ...opts.env, ...SAFE_ENV },
        }).toString();
    } catch (err) {
        const e = err as Error & cp.SpawnSyncReturns<Buffer>;
        const stderr = e.stderr ? String(e.stderr).trim().slice(-2000) : '';
        const detail = e.signal
            ? `killed by signal ${e.signal}`
            : e.status !== null && e.status !== undefined
                ? `exit code ${e.status}`
                : 'failed to spawn';
        throw new Error(`${command} ${args.join(' ')} failed (${detail})${stderr ? `: ${stderr}` : ''}`, { cause: err });
    }
}

/**
 * Count the number of features in a line-delimited GeoJSON file
 * @param filePath Path to the .geojsonld file
 * @returns Number of features
 */
export async function countFeatures(filePath: string): Promise<number> {
    let count = 0;
    const readStream = fs.createReadStream(filePath);
    const rl = readline.createInterface({
        input: readStream,
        crlfDelay: Infinity,
    });

    for await (const line of rl) {
        if (!line.trim()) continue;
        try {
            const feat = JSON.parse(line);
            if (feat.type === 'Feature' || feat.type === 'FeatureCollection') {
                count++;
            }
        } catch {
            // Skip invalid lines
        }
    }

    return count;
}
