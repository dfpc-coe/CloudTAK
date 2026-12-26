import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';

/** GDAL drivers that dereference other files, URLs or databases named by their input */
const GDAL_SKIP = [
    'VRT', 'OGR_VRT', 'DERIVED', 'GTI', 'GDALG', 'MRF',
    'HTTP', 'WCS', 'WMS', 'WMTS', 'WFS', 'OAPIF', 'OGCAPI', 'CSW',
    'STACTA', 'STACIT', 'PLMOSAIC', 'PLSCENES', 'EEDA', 'EEDAI', 'DAAS',
    'NGW', 'Carto', 'AmigoCloud', 'Elasticsearch',
    'PostgreSQL', 'PostGISRaster', 'MySQL', 'MSSQLSpatial', 'ODBC', 'PGeo', 'ADBC',
];

const SAFE_ENV: Record<string, string> = {
    GDAL_SKIP: GDAL_SKIP.join(','),
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS: `.${randomUUID()}`,
};

const ENV_PASSTHROUGH = [
    'PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'TZ',
    'LANG', 'LC_ALL', 'LC_CTYPE',
    'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH',
    'GDAL_DATA', 'GDAL_DRIVER_PATH', 'PROJ_DATA', 'PROJ_LIB',
];

/**
 * When set, conversion tools (GDAL, Tippecanoe, PMTiles) run as this
 * `user` or `user:group` via su-exec, so a tool that reads an uploaded
 * file cannot read the worker process's files or memory. Off by default;
 * the image must provide the user and su-exec, and the worker relaxes each
 * job directory with shareWorkDir so the dropped user can reach it.
 */
const CHILD_RUN_AS = process.env.CHILD_RUN_AS;

/**
 * Wrap a command so it runs as the CHILD_RUN_AS user, when one is set
 *
 * @param command Executable to run
 * @param args Arguments to pass to the executable
 * @returns The command and arguments to spawn, wrapped with su-exec when enabled
 */
export function dropPrivilege(command: string, args: string[]): [string, string[]] {
    if (!CHILD_RUN_AS) return [command, args];
    return ['su-exec', [CHILD_RUN_AS, command, ...args]];
}

/**
 * Make a per-job working directory reachable by the CHILD_RUN_AS user, when
 * one is set. The directory is ephemeral and removed after the job. Symlinks
 * are left untouched so a link in an upload cannot widen access to its target.
 *
 * @param dir Working directory to relax
 */
export function shareWorkDir(dir: string): void {
    if (!CHILD_RUN_AS) return;

    const walk = (entry: string): void => {
        const stat = fs.lstatSync(entry);
        if (stat.isSymbolicLink()) return;
        fs.chmodSync(entry, stat.isDirectory() ? 0o777 : 0o666);
        if (stat.isDirectory()) {
            for (const child of fs.readdirSync(entry)) walk(path.join(entry, child));
        }
    };

    walk(dir);
}

/**
 * Environment for a child process - only the variables needed to locate
 * binaries, libraries and data files, never the worker's secrets
 *
 * @returns Environment containing only the allowed variables that are set
 */
export function childEnv(): Record<string, string> {
    const env: Record<string, string> = {};
    for (const key of ENV_PASSTHROUGH) {
        const value = process.env[key];
        if (value !== undefined) env[key] = value;
    }
    return env;
}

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
    const [spawnCommand, spawnArgs] = dropPrivilege(command, args);
    try {
        return cp.execFileSync(spawnCommand, spawnArgs, {
            maxBuffer: 100 * 1024 * 1024,
            ...opts,
            env: { ...childEnv(), ...opts.env, ...SAFE_ENV },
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
