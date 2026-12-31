import fs from 'node:fs/promises';
import type { Message, LocalMessage, Transform, ConvertResponse } from '../types.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import StreamZip from 'node-stream-zip';
import { kml } from '../togeojson/index.ts';
import { isSafeUrl } from '@tak-ps/node-safeurl';
import { fetch } from '@tak-ps/node-safeurl';
import { privateDir, readFile, run } from '../utils.ts';

const OVERLAY_FORMATS = ['PNG', 'JPEG', 'GTiff', 'GIF', 'BMP', 'WEBP'];

const MAX_NETWORK_LINK_DEPTH = 3;
const NETWORK_LINK_FETCH_TIMEOUT_MS = 10_000;

const ICON_FETCH_TIMEOUT_MS = 10_000;
const MAX_ICON_BYTES = 1024 * 1024;
const MAX_REMOTE_ICONS = 500;

const ICON_SCRIPT = fileURLToPath(new URL(`../icon.${import.meta.url.endsWith('.ts') ? 'ts' : 'js'}`, import.meta.url));

export default class KML implements Transform {
    static register() {
        return {
            inputs: ['.kml', '.kmz'],
        };
    }

    msg: Message;
    local: LocalMessage;

    remoteIcons = 0;
    files: string[] | null = null;

    constructor(
        msg: Message,
        local: LocalMessage,
    ) {
        this.msg = msg;
        this.local = local;
    }

    /**
     * Find an icon bundled with the import, by its path relative to the KML
     * or failing that as the trailing path of any file of the import
     *
     * @param iconName Path of the icon as the KML refers to it
     * @param localDir Directory of the KML that refers to it
     * @returns Path of the icon, or null if the import does not contain it
     */
    async resolveIcon(iconName: string, localDir: string | null): Promise<string | null> {
        const root = await fs.realpath(this.local.tmpdir);
        const name = path.normalize(iconName);

        if (localDir) {
            const real = await fs.realpath(path.resolve(localDir, name)).catch(() => null);
            if (real && real.startsWith(root + path.sep)) return real;
        }

        if (!this.files) {
            const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
            this.files = entries
                .filter(entry => entry.isFile())
                .map(entry => path.join(entry.parentPath, entry.name));
        }

        return this.files.find(file => file.endsWith(path.sep + name)) ?? null;
    }

    async fetchFeatures(
        kmlContent: string,
        icons: Map<string, Buffer>,
        depth: number,
        baseUrl: string | null = null,
        localDir: string | null = null,
        visited: Set<string> = new Set(),
    ): Promise<ReturnType<typeof kml>['features']> {
        const allFeatures = kml(kmlContent).features;

        const features: ReturnType<typeof kml>['features'] = [];

        for (const feat of allFeatures) {
            if (!feat.properties) feat.properties = {};

            if (feat.properties['@geometry-type'] === 'networklink') {
                if (depth >= MAX_NETWORK_LINK_DEPTH) {
                    console.warn(`NetworkLink skipped — max depth of ${MAX_NETWORK_LINK_DEPTH} reached`);
                    continue;
                }

                let href = feat.properties.href as string | undefined;

                if (!href) {
                    console.warn('NetworkLink has no href, skipping');
                    continue;
                }

                // Reject any explicit URI scheme other than http / https before local-path handling
                if (href.includes('://') && !href.startsWith('http://') && !href.startsWith('https://')) {
                    console.warn(`NetworkLink ${href} skipped — unsupported protocol`);
                    continue;
                }

                if (!href.startsWith('http://') && !href.startsWith('https://')) {
                    if (localDir) {
                        // Local relative resolution — path must stay within tmpdir
                        const resolved = path.resolve(localDir, href);
                        const tmpdirSafe = path.resolve(this.local.tmpdir);

                        if (resolved !== tmpdirSafe && !resolved.startsWith(tmpdirSafe + path.sep)) {
                            console.warn(`NetworkLink ${href} would escape data directory, skipping`);
                            continue;
                        }

                        if (visited.has(resolved)) {
                            console.warn(`NetworkLink ${resolved} already visited, skipping`);
                            continue;
                        }

                        visited.add(resolved);

                        try {
                            const localContent = readFile(resolved).toString('utf8');
                            const linkedFeatures = await this.fetchFeatures(
                                localContent, icons, depth + 1, null, path.dirname(resolved), visited,
                            );
                            features.push(...linkedFeatures);
                        } catch (err) {
                            console.warn(`NetworkLink local file ${href} not readable (${String(err)})`);
                        }

                        continue;
                    } else if (baseUrl) {
                        // HTTP relative resolution — resolved URL must stay on the same origin
                        let resolved: URL;
                        try {
                            resolved = new URL(href, baseUrl);
                        } catch {
                            console.warn(`NetworkLink href ${href} could not be resolved relative to ${baseUrl}, skipping`);
                            continue;
                        }

                        const base = new URL(baseUrl);
                        if (resolved.origin !== base.origin) {
                            console.warn(`NetworkLink ${href} resolved to a different origin (${resolved.origin}), skipping`);
                            continue;
                        }

                        href = resolved.toString();
                        // fall through to SSRF check and fetch below
                    } else {
                        console.warn(`NetworkLink ${href} is relative but no base URL or local directory is available, skipping`);
                        continue;
                    }
                }

                let url: URL;
                const urlObj = new URL(href);
                const hostname = urlObj.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
                if (process.env.StackName !== 'test' && hostname !== 'localhost' && !hostname.endsWith('.localhost') && hostname !== '127.0.0.1') {
                    const { safe, url: safeUrl, reason } = await isSafeUrl(href);
                    if (!safe || !safeUrl) {
                        console.warn(`NetworkLink ${href} skipped — ${reason}`);
                        continue;
                    }
                    url = safeUrl;
                } else {
                    url = urlObj;
                }

                // Normalise the URL for deduplication (strip trailing slash, lowercase host)
                url.hostname = url.hostname.toLowerCase();
                if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
                    url.pathname = url.pathname.replace(/\/+$/, '');
                }
                const normalized = url.toString();
                if (visited.has(normalized)) {
                    console.warn(`NetworkLink ${normalized} already visited, skipping`);
                    continue;
                }

                visited.add(normalized);

                try {
                    const res = await fetch(normalized, {
                        signal: AbortSignal.timeout(NETWORK_LINK_FETCH_TIMEOUT_MS),
                    });

                    if (!res.ok) throw new Error(`HTTP ${res.status} ${await res.text()}`);

                    const buf = Buffer.from(await res.arrayBuffer());

                    // Detect KMZ by ZIP magic bytes (PK\x03\x04) since content-type is unreliable
                    const isKmz = buf.length >= 4
                        && buf[0] === 0x50 && buf[1] === 0x4B
                        && buf[2] === 0x03 && buf[3] === 0x04;

                    let linkedFeatures: ReturnType<typeof kml>['features'];

                    if (isKmz) {
                        const extractDir = privateDir(this.local.tmpdir, 'nl-');
                        const tmpKmzPath = `${extractDir}.kmz`;
                        await fs.writeFile(tmpKmzPath, buf, { flag: 'wx' });
                        const zip = new StreamZip.async({ file: tmpKmzPath });
                        try {
                            const entries = await zip.entries();

                            // Validate all ZIP entries before extraction to prevent path traversal
                            const extractDirResolved = path.resolve(extractDir);
                            let hasUnsafeEntry = false;
                            for (const entry of Object.values(entries)) {
                                const entryResolved = path.resolve(extractDir, entry.name);
                                if (!entryResolved.startsWith(extractDirResolved + path.sep) && entryResolved !== extractDirResolved) {
                                    console.warn(`NetworkLink ${normalized} KMZ path traversal attempt detected (${entry.name}), skipping`);
                                    hasUnsafeEntry = true;
                                }
                            }
                            if (hasUnsafeEntry) {
                                console.warn(`NetworkLink ${normalized} KMZ contains unsafe ZIP entries, skipping extraction`);
                                continue;
                            }

                            let kmlFileName = 'doc.kml';

                            if (!entries['doc.kml']) {
                                // Look for alternative KML files if doc.kml doesn't exist
                                const kmlFiles = Object.keys(entries).filter(name => name.toLowerCase().endsWith('.kml'));

                                if (kmlFiles.length === 0) {
                                    console.warn(`NetworkLink ${normalized} KMZ has no KML files, skipping`);
                                    continue;
                                } else if (kmlFiles.length > 1) {
                                    console.warn(`NetworkLink ${normalized} KMZ has multiple KML files but no doc.kml, skipping`);
                                    continue;
                                } else {
                                    kmlFileName = kmlFiles[0];
                                    console.log(`NetworkLink ${normalized} KMZ using ${kmlFileName} instead of doc.kml`);
                                }
                            }

                            const kmlFileResolved = path.resolve(extractDir, kmlFileName);
                            if (kmlFileResolved !== extractDirResolved && !kmlFileResolved.startsWith(extractDirResolved + path.sep)) {
                                console.warn(`NetworkLink ${normalized} KMZ path traversal attempt detected (${kmlFileName}), skipping`);
                                continue;
                            }

                            // Extract everything so icon assets bundled in the linked KMZ are available on disk for the icon resolver.
                            await zip.extract(null, extractDir);
                            this.files = null;
                            const kmlContent = await fs.readFile(kmlFileResolved, 'utf8');

                            // Use the directory containing the extracted KML as localDir so
                            // relative paths (icon refs, nested NetworkLinks) resolve correctly.
                            const kmlDir = path.dirname(kmlFileResolved);
                            linkedFeatures = await this.fetchFeatures(kmlContent, icons, depth + 1, normalized, kmlDir, visited);
                        } finally {
                            await zip.close();
                            await fs.unlink(tmpKmzPath).catch(() => { /* ignore */ });
                        }
                    } else {
                        linkedFeatures = await this.fetchFeatures(buf.toString('utf8'), icons, depth + 1, normalized, null, visited);
                    }

                    features.push(...linkedFeatures);
                } catch (err) {
                    // More detailed fetch error logging
                    const chain: string[] = [];
                    let current: unknown = err;
                    while (current instanceof Error) {
                        const parts = [`${current.name}: ${current.message}`];
                        const meta = current as { code?: string; errno?: number; syscall?: string; hostname?: string };
                        if (meta.code) parts.push(`code=${meta.code}`);
                        if (meta.errno !== undefined) parts.push(`errno=${meta.errno}`);
                        if (meta.syscall) parts.push(`syscall=${meta.syscall}`);
                        if (meta.hostname) parts.push(`hostname=${meta.hostname}`);
                        chain.push(parts.join(' '));
                        current = (current as { cause?: unknown }).cause;
                    }

                    const isTimeout = err instanceof Error && err.name === 'TimeoutError';

                    console.warn(
                        `NetworkLink ${normalized} not retrievable`
                        + ` (depth=${depth}, timeout=${NETWORK_LINK_FETCH_TIMEOUT_MS}ms`
                        + (isTimeout ? ', request exceeded timeout' : '')
                        + `): ${chain.join(' <- caused by: ')}`,
                    );

                    if (err instanceof Error && err.stack) {
                        console.warn(`NetworkLink ${normalized} stack:\n${err.stack}`);
                    }
                }

                continue;
            }

            if (feat.properties.icon && !icons.has(feat.properties.icon as string)) {
                if ((feat.properties.icon as string).startsWith('http')) {
                    this.remoteIcons++;

                    if (this.remoteIcons > MAX_REMOTE_ICONS) {
                        if (this.remoteIcons === MAX_REMOTE_ICONS + 1) console.warn(`limit of ${MAX_REMOTE_ICONS} remote icons reached, skipping the rest`);
                    } else {
                        try {
                            const res = await fetch(feat.properties.icon as string, {
                                timeout: ICON_FETCH_TIMEOUT_MS,
                                maxBytes: MAX_ICON_BYTES,
                            });

                            if (!res.ok) {
                                void res.body?.cancel().catch(() => undefined);
                                throw new Error(`HTTP ${res.status}`);
                            }

                            const iconbuffer = Buffer.from(await res.arrayBuffer());

                            icons.set(feat.properties.icon as string, iconbuffer);
                        } catch (err) {
                            console.warn(`icon ${String(feat.properties.icon)} not retrievable (${String(err)})`);
                        }
                    }
                } else {
                    // An unresolvable icon downgrades the feature to default
                    // styling - it must not drop the feature itself (standalone
                    // KML files routinely reference icon files that were never
                    // bundled alongside them)
                    const iconName = feat.properties.icon as string;
                    if (iconName.includes('..') || path.isAbsolute(iconName)) {
                        console.warn(`icon ${iconName} rejected — invalid path`);
                    } else {
                        const resolvedIcon = await this.resolveIcon(iconName, localDir);

                        if (!resolvedIcon) {
                            console.warn(`icon ${iconName} not found`);
                        } else {
                            try {
                                icons.set(iconName, readFile(resolvedIcon));
                            } catch (err) {
                                console.warn(`icon ${iconName} not readable (${String(err)})`);
                            }
                        }
                    }
                }
            }

            features.push(feat);
        }

        return features;
    }

    private async extractGroundOverlayRasters(
        kmlContent: string,
        baseDir: string,
    ): Promise<string[]> {
        const matches = Array.from(kmlContent.matchAll(/<GroundOverlay\b[\s\S]*?<Icon[\s\S]*?<href>([\s\S]*?)<\/href>[\s\S]*?<LatLonBox[\s\S]*?<north>([\s\S]*?)<\/north>[\s\S]*?<south>([\s\S]*?)<\/south>[\s\S]*?<east>([\s\S]*?)<\/east>[\s\S]*?<west>([\s\S]*?)<\/west>[\s\S]*?<\/LatLonBox>[\s\S]*?<\/GroundOverlay>/gi));
        const childAssets: string[] = [];
        const seen = new Set<string>();
        const root = await fs.realpath(baseDir);

        for (const [index, match] of matches.entries()) {
            const [, hrefRaw = '', northRaw = '', southRaw = '', eastRaw = '', westRaw = ''] = match;
            const href = hrefRaw.trim();
            const north = Number.parseFloat(northRaw.trim());
            const south = Number.parseFloat(southRaw.trim());
            const east = Number.parseFloat(eastRaw.trim());
            const west = Number.parseFloat(westRaw.trim());

            if (!href || Number.isNaN(north) || Number.isNaN(south) || Number.isNaN(east) || Number.isNaN(west)) {
                continue;
            }

            const resolved = href.startsWith('http://') || href.startsWith('https://')
                ? null
                : path.resolve(baseDir, href);

            if (!resolved) {
                continue;
            }

            const real = await fs.realpath(resolved).catch(() => null);
            if (!real || path.relative(root, real).startsWith('..') || path.isAbsolute(path.relative(root, real))) {
                continue;
            }

            const imageKey = real;
            if (seen.has(imageKey)) continue;
            seen.add(imageKey);

            const stem = path.basename(real, path.extname(real));
            const tifPath = path.join(this.local.tmpdir, `ground-overlay-${index}-${stem}.tif`);
            const mbtilesPath = path.join(this.local.tmpdir, `ground-overlay-${index}-${stem}.mbtiles`);
            const pmtilesPath = path.join(this.local.tmpdir, `ground-overlay-${index}-${stem}.pmtiles`);

            run('gdal_translate', [
                ...OVERLAY_FORMATS.flatMap(format => ['-if', format]),
                '-of', 'GTiff',
                '-a_srs', 'EPSG:4326',
                '-a_ullr', String(west), String(north), String(east), String(south),
                real,
                tifPath,
            ]);

            run('gdal', [
                'raster', 'convert',
                '--overwrite',
                '--input-format', 'GTiff',
                tifPath,
                mbtilesPath,
            ]);

            run('pmtiles', ['convert', mbtilesPath, pmtilesPath]);
            childAssets.push(pmtilesPath);
        }

        return childAssets;
    }

    async convert(): Promise<ConvertResponse> {
        const icons = new Map<string, Buffer>();

        let asset;

        if (this.local.ext === '.kmz') {
            const zip = new StreamZip.async({
                file: this.local.raw,
            });

            try {
                const preentries = await zip.entries();

                // Validate all ZIP entries before extraction to prevent path traversal
                const tmpdirResolved = privateDir(this.local.tmpdir, 'kmz-');
                for (const entry of Object.values(preentries)) {
                    const entryResolved = path.resolve(tmpdirResolved, entry.name);
                    if (!entryResolved.startsWith(tmpdirResolved + path.sep) && entryResolved !== tmpdirResolved) {
                        throw new Error(`Path traversal attempt detected in KMZ: ${entry.name}`);
                    }
                }

                let kmlFileName = 'doc.kml';

                if (!preentries['doc.kml']) {
                    // Look for alternative KML files if doc.kml doesn't exist
                    const kmlFiles = Object.keys(preentries).filter(name => name.toLowerCase().endsWith('.kml'));

                    if (kmlFiles.length === 0) {
                        throw new Error('No KML files found in KMZ');
                    } else if (kmlFiles.length > 1) {
                        throw new Error('Multiple KML files found in KMZ but no doc.kml - ambiguous which file to use');
                    } else {
                        kmlFileName = kmlFiles[0];
                        console.log(`Using ${kmlFileName} instead of doc.kml in KMZ`);
                    }
                }

                const kmlFileResolved = path.resolve(tmpdirResolved, kmlFileName);
                if (kmlFileResolved !== tmpdirResolved && !kmlFileResolved.startsWith(tmpdirResolved + path.sep)) {
                    throw new Error(`Path traversal attempt detected in KMZ: ${kmlFileName}`);
                }

                await zip.extract(null, tmpdirResolved);

                asset = kmlFileResolved;
            } finally {
                await zip.close();
            }
        } else {
            asset = path.resolve(this.local.raw);
        }

        const features = await this.fetchFeatures(String(await fs.readFile(asset)), icons, 0, null, path.dirname(asset));

        console.error('ok - converted to GeoJSON');

        const output = path.resolve(this.local.tmpdir, this.local.id + '.geojsonld');

        await fs.writeFile(output, features.map((feat) => {
            return JSON.stringify(feat);
        }).join('\n'));

        const iconMap = new Set<{
            name: string;
            data: string;
        }>();

        if (icons.size) {
            try {
                const names = Array.from(icons.keys());
                const resized = JSON.parse(run(process.execPath, [ICON_SCRIPT], {
                    input: JSON.stringify(names.map(name => icons.get(name)!.toString('base64'))),
                })) as Array<string | null>;

                for (const [i, name] of names.entries()) {
                    if (!resized[i]) {
                        console.error(`failing to process ${name}`);
                        continue;
                    }

                    iconMap.add({
                        name,
                        data: `data:image/png;base64,${resized[i]}`,
                    });
                }
            } catch (err) {
                console.error('failing to process icons', err);
            }
        }

        const groundOverlayAssets = await this.extractGroundOverlayRasters(String(await fs.readFile(asset)), path.dirname(asset));
        const children = groundOverlayAssets.length
            ? groundOverlayAssets.map(assetPath => ({
                    name: path.basename(assetPath),
                    path: assetPath,
                    ext: path.extname(assetPath),
                    children: [],
                }))
            : undefined;

        if (iconMap.size) {
            return {
                asset: output,
                children,
                icons: iconMap,
            };
        } else {
            return {
                asset: output,
                children,
            };
        }
    }
}
