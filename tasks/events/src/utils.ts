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

/** Longest a single conversion tool may run before it is killed */
export const TOOL_TIMEOUT = 2 * 60 * 60 * 1000;

/**
 * Name or uid of the first of a range of unprivileged users the conversion
 * tools (GDAL, Tippecanoe, PMTiles, the icon resizer) run as via su-exec.
 * Each concurrent import uses the uid & gid at its slot's offset into the
 * range, so the tools of one import cannot reach the files or processes of
 * another. Unset runs the tools as the worker's own user.
 */
const CHILD_RUN_AS = process.env.CHILD_RUN_AS;

let currentSlot = 0;
let baseIdentity: { uid: number; gid: number } | undefined;

/**
 * Select the slot the tools started by this thread run under
 *
 * @param slot Slot of the import within the worker pool
 */
export function useSlot(slot: number): void {
    currentSlot = slot;
}

/**
 * Resolve the user a slot's tools run as, when CHILD_RUN_AS is set
 *
 * @param slot Slot of the import within the worker pool
 * @returns The uid & gid, or undefined when tools are not dropped
 */
export function childIdentity(slot: number = currentSlot): { uid: number; gid: number } | undefined {
    if (!CHILD_RUN_AS) return undefined;

    if (!baseIdentity) {
        if (/^\d+$/.test(CHILD_RUN_AS)) {
            baseIdentity = { uid: Number(CHILD_RUN_AS), gid: Number(CHILD_RUN_AS) };
        } else {
            const entry = fs.readFileSync('/etc/passwd', 'utf8')
                .split('\n')
                .map(line => line.split(':'))
                .find(fields => fields[0] === CHILD_RUN_AS);
            if (!entry) throw new Error(`CHILD_RUN_AS user '${CHILD_RUN_AS}' does not exist`);
            baseIdentity = { uid: Number(entry[2]), gid: Number(entry[3]) };
        }

        if (!baseIdentity.uid || !baseIdentity.gid) throw new Error('CHILD_RUN_AS must not be root');
    }

    return { uid: baseIdentity.uid + slot, gid: baseIdentity.gid + slot };
}

/**
 * Wrap a command so it runs as the slot's unprivileged user, when one is set
 *
 * @param command Executable to run
 * @param args Arguments to pass to the executable
 * @returns The command and arguments to spawn, wrapped with su-exec when enabled
 */
export function dropPrivilege(command: string, args: string[]): [string, string[]] {
    const identity = childIdentity();
    if (!identity) return [command, args];
    return ['su-exec', [`${identity.uid}:${identity.gid}`, command, ...args]];
}

/**
 * Let the slot's unprivileged user write new files into a working directory.
 * The directory stays owned by the worker with the sticky bit set, so the
 * tools can read but not replace what the worker placed there, and no other
 * slot can enter it.
 *
 * @param dir Working directory to share
 */
export function shareWorkDir(dir: string): void {
    const identity = childIdentity();
    if (!identity) return;

    fs.chownSync(dir, process.getuid!(), identity.gid);
    fs.chmodSync(dir, 0o1770);
}

/**
 * Create a directory only the worker can write to, inside a working directory
 * the tools can also write to
 *
 * @param parent Working directory to create it in
 * @param prefix Prefix of the directory name
 * @returns Path of the new directory
 */
export function privateDir(parent: string, prefix: string): string {
    const dir = fs.mkdtempSync(path.join(parent, prefix));
    fs.chmodSync(dir, 0o755);
    return dir;
}

/**
 * Kill every process left running as a slot's unprivileged user
 *
 * @param slot Slot of the import within the worker pool
 */
export function reapChildren(slot: number = currentSlot): void {
    const identity = childIdentity(slot);
    if (!identity) return;

    try {
        cp.execFileSync('su-exec', [`${identity.uid}:${identity.gid}`, 'kill', '-KILL', '-1'], {
            stdio: 'ignore',
            env: childEnv(),
        });
    } catch {
        // Nothing was left running
    }
}

/**
 * Open a file a tool may have written, refusing a symbolic link or anything
 * other than a regular file
 *
 * @param file Path of the file
 * @returns Open file descriptor
 */
export function openRegular(file: string): number {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);

    if (!fs.fstatSync(fd).isFile()) {
        fs.closeSync(fd);
        throw new Error(`Not a regular file: '${path.basename(file)}'`);
    }

    return fd;
}

/**
 * Stream a file a tool may have written - see openRegular
 *
 * @param file Path of the file
 * @returns Stream of the file's content
 */
export function readStream(file: string): fs.ReadStream {
    return fs.createReadStream(file, { fd: openRegular(file) });
}

/**
 * Read a file a tool may have written - see openRegular
 *
 * @param file Path of the file
 * @returns The file's content
 */
export function readFile(file: string): Buffer {
    const fd = openRegular(file);
    try {
        return fs.readFileSync(fd);
    } finally {
        fs.closeSync(fd);
    }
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
            timeout: TOOL_TIMEOUT,
            killSignal: 'SIGKILL',
            ...opts,
            env: { ...childEnv(), ...opts.env, ...SAFE_ENV },
        }).toString();
    } catch (err) {
        const e = err as Error & cp.SpawnSyncReturns<Buffer> & { code?: string };
        const stderr = e.stderr ? String(e.stderr).trim().slice(-2000) : '';
        const detail = e.code === 'ETIMEDOUT'
            ? 'timed out'
            : e.signal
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
    const rl = readline.createInterface({
        input: readStream(filePath),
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
