import CP from 'child_process';
import type { Readable } from 'node:stream';
import stream from 'node:stream';
import { TOOL_TIMEOUT, childEnv, dropPrivilege } from './utils.ts';

/**
 * Create a new Tippecanoe instance
 *
 * @class
 */
export default class Tippecanoe {
    constructor() {
        try {
            CP.execSync('tippecanoe --version 2>&1');
            CP.execSync('which tile-join');
        } catch (err) {
            throw new Error(`tippecanoe not installed`, { cause: err });
        }
    }

    /**
     * Generate a Mapbox Vector Tileset given a line delimited stream of GeoJSON features
     *
     * @param {Stream} feats Stream of GeoJSON features to vectorize
     * @param {String} output_path Path to write mbtiles to
     * @param {Object} options Optional Options
     * @param {boolean} options.std Squelch tippecanoe stderr/stdout [default: false]
     * @param {boolean} options.quiet Don't print progress messages [default: false]
     * @param {String} options.name Human-readable name for the tileset
     * @param {String} options.attribution Attribution (HTML) to be shown with maps that use data from this tileset
     * @param {String} options.description Description for the tileset
     * @param {String} options.layer Layer name to put the data to [Default: out]
     * @param {Object} options.zoom Zoom Options
     * @param {Number} options.zoom.max Max zoom of tiles
     * @param {Number} options.zoom.min Min zoom of tiles
     * @param {Number} options.zoom.base Base zoom level after which points are dropped
     * @param {Boolean} options.force Delete the mbtiles file if it already exists instead of giving an error
     * @param {Object} options.limit Limit Options
     * @param {Boolean} [options.limit.features=true] Limit tiles to 200,000 features
     * @param {Boolean} [options.limit.size=true] Limit tiles to 500K bytes
     *
     * @returns {Promise} true if the vectorization succeeds
     */
    tile(
        feats: Readable,
        output_path: string,
        options?: {
            std?: boolean;
            quiet?: boolean;
            name?: string;
            attribution?: string;
            description?: string;
            layer?: string;
            zoom?: {
                base?: number;
                max?: number;
                min?: number;
            };
            force?: boolean;
            limit?: {
                features?: boolean;
                size?: boolean;
            };
        },
    ) {
        return new Promise((resolve, reject) => {
            if (!feats) return reject(new Error('feats required'));
            if (!output_path) return reject(new Error('output_path required'));

            if (!options) options = {};
            if (!options.zoom) options.zoom = {};
            if (!options.limit) options.limit = {};

            const base = [
                '-o', output_path,
            ];

            base.push(...['-l', options.layer || 'out']);

            if (options.force) base.push('-f');
            if (options.limit.features === false) base.push('--no-feature-limit');
            if (options.limit.size === false) base.push('--no-tile-size-limit');
            if (options.zoom.max !== undefined) base.push(...['--maximum-zoom', String(options.zoom.max)]);
            if (options.zoom.min !== undefined) base.push(...['--minimum-zoom', String(options.zoom.min)]);
            if (options.zoom.base !== undefined) base.push(...['--base-zoom', String(options.zoom.base)]);
            if (options.name) base.push(...['-n', options.name]);
            if (options.attribution) base.push(...['-A', options.attribution]);
            if (options.description) base.push(...['-N', options.description]);
            if (options.quiet) base.push('--quiet');

            console.log(`tippecanoe ${base.join(' ')}`);
            let stderr = '';
            const [cmd, args] = dropPrivilege('tippecanoe', base);
            const tippecanoe = CP.spawn(cmd, args, {
                env: childEnv(),
                timeout: TOOL_TIMEOUT,
                killSignal: 'SIGKILL',
            })
                .on('error', reject)
                .on('close', (code, signal) => {
                    if (code !== 0) {
                        const detail = signal ? `killed by signal ${signal}` : `exited with code ${code}`;
                        return reject(new Error(`tippecanoe ${detail}${stderr ? `: ${stderr.trim()}` : ''}`));
                    }
                    resolve(code);
                });

            // Keep the tail of stderr so a failure surfaces the actual error
            tippecanoe.stderr.on('data', (chunk) => {
                stderr = (stderr + chunk).slice(-2000);
            });

            if (options.std) {
                tippecanoe.stdout.pipe(process.stdout);
                tippecanoe.stderr.pipe(process.stderr);
            }

            stream.pipeline(
                feats,
                tippecanoe.stdin, (err) => {
                    if (err) return reject(err);
                });
        });
    }

    /**
     * Join multiple MBTiles into a single MBTiles
     *
     * @param {String} output_path Path to input MBTiles
     * @param {String[]} inputs Array of paths to input MBTiles
     * @param {Object} options Optional Options
     * @param {boolean} options.std Don't squelch tippecanoe stderr/stdout [default: false]
     * @param {Boolean} options.force Delete the mbtiles file if it already exists instead of giving an error
     * @param {Object} options.limit Limit Options
     * @param {Boolean} [options.limit.features=true] Limit tiles to 200,000 features
     * @param {Boolean} [options.limit.size=true] Limit tiles to 500K bytes
     *
     * @returns {Promise}
     */
    join(
        output_path: string,
        inputs: string[],
        options?: {
            std?: boolean;
            force?: boolean;
            limit?: {
                features?: boolean;
                size?: boolean;
            };
        },
    ) {
        return new Promise((resolve, reject) => {
            if (!output_path) return reject(new Error('output_path required'));
            if (!inputs || !inputs.length) return reject(new Error('inputs required'));

            if (!options) options = {};
            if (!options.limit) options.limit = {};

            let base = [
                '-o', output_path,
            ].concat(inputs);

            if (options.force) base = base.concat(['-f']);
            if (options.limit.features === false) base = base.concat(['--no-feature-limit']);
            if (options.limit.size === false) base = base.concat(['--no-tile-size-limit']);

            let stderr = '';
            const [cmd, args] = dropPrivilege('tile-join', base);
            const tilejoin = CP.spawn(cmd, args, {
                env: childEnv(),
                timeout: TOOL_TIMEOUT,
                killSignal: 'SIGKILL',
            })
                .on('error', reject)
                .on('close', (code, signal) => {
                    if (code !== 0) {
                        const detail = signal ? `killed by signal ${signal}` : `exited with code ${code}`;
                        return reject(new Error(`tile-join ${detail}${stderr ? `: ${stderr.trim()}` : ''}`));
                    }
                    resolve(code);
                });

            // Keep the tail of stderr so a failure surfaces the actual error
            tilejoin.stderr.on('data', (chunk) => {
                stderr = (stderr + chunk).slice(-2000);
            });

            if (options.std) {
                tilejoin.stdout.pipe(process.stdout);
                tilejoin.stderr.pipe(process.stderr);
            }
        });
    }
}
