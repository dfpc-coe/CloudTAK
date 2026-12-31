import DataTransform from './transform.ts';
import { isZipFile } from './sniff.ts';
import { readStream, reapChildren, shareWorkDir, useSlot } from './utils.ts';
import { randomUUID } from 'node:crypto';
import { Upload } from '@aws-sdk/lib-storage';
import { EventEmitter } from 'node:events';
import type { Message, LocalMessage, Asset, ProfileFeature, Basemap as BasemapResponse } from './types.ts';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import s3client from './s3.ts';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { pipeline } from 'node:stream/promises';
import { CoTParser, DataPackage, Iconset, Basemap } from '@tak-ps/node-cot';
import { createImportResult } from './api.ts';
import { fetch } from '@tak-ps/node-safeurl';
import { gpxGen } from './togeojson/index.ts';
import type { LineString, Point } from 'geojson';
import { segment } from './segment.ts';

const SHAPEFILE_SIDECAR_EXTENSIONS = new Set(['.dbf', '.prj', '.qix', '.sbn', '.sbx', '.shx']);

export default class Worker extends EventEmitter {
    msg: Message;

    constructor(msg: Message) {
        super();

        this.msg = msg;
    }

    normalizeBasemapFormat(tileType?: string): string | undefined {
        if (!tileType) return undefined;

        return tileType.replace(/^image\//, '').toLowerCase();
    }

    async process() {
        let local: LocalMessage | undefined = undefined;

        useSlot(this.msg.slot ?? 0);
        const systemTmpdir = process.env.TMPDIR;

        const cleanup = async () => {
            reapChildren();

            if (systemTmpdir === undefined) {
                delete process.env.TMPDIR;
            } else {
                process.env.TMPDIR = systemTmpdir;
            }

            if (local) await fs.promises.rm(local.tmpdir, { recursive: true, force: true });
        };

        try {
            console.error(`Import: ${this.msg.job.id}`, JSON.stringify(this.msg.job));

            const s3 = s3client();

            const tmpdir = fs.mkdtempSync(path.resolve(os.tmpdir(), 'cloudtak-'));
            this.emit('tmpdir', tmpdir);
            shareWorkDir(tmpdir);
            // Archives are extracted & tools keep their temporary files inside the job directory
            process.env.TMPDIR = tmpdir;
            let { ext } = path.parse(this.msg.job.name);
            const originalExt = ext;
            ext = ext.toLowerCase();
            const name = `${this.msg.job.id}${ext}`;

            local = {
                id: this.msg.job.id,
                ext,
                name: this.msg.job.name,
                tmpdir,
                raw: path.resolve(tmpdir, name),
            };

            await pipeline(
                // @ts-expect-error 'StreamingBlobPayloadOutputTypes | undefined' is not assignable to parameter of type 'ReadableStream'
                (await s3.send(new GetObjectCommand({
                    Bucket: this.msg.bucket,
                    Key: `import/${local.id}${originalExt}`,
                }))).Body,
                fs.createWriteStream(local.raw),
            );

            if (await isZipFile(local.raw)) {
                await this.processArchive(local);
            } else {
                await this.processFile(local);
            }

            await cleanup();

            this.emit('success');
        } catch (err) {
            console.error(`import: ${this.msg.job.id} Error: `, err);

            await cleanup();

            this.emit('error', err);
        }
    }

    /**
     * Processes a zip file that may or may not be a DataPackage.
     * Zip Files that are not valid datapackages will be standardize to the same interface
     *
     * @param local - Local File Information Object
     */
    async processArchive(local: LocalMessage): Promise<void> {
        const pkg = await DataPackage.parse(local.raw, {
            cleanup: false,
            strict: false,
        });

        shareWorkDir(pkg.path);

        // If a .kml is present at the root level, assume an actual KMZ and process as a single file upload
        if (local.ext.toLowerCase() === '.kmz' && pkg.contents.some((content) => {
            const p = path.parse(content._attributes.zipEntry);
            return !p.dir && p.ext.toLowerCase() === '.kml';
        })) {
            return await this.processFile(local);
        }

        const s3 = s3client();

        const cots = await pkg.cots();
        for (const cot of cots) {
            const feat = await CoTParser.to_geojson(cot);

            if (feat.properties.attachments) {
                const attachments = await pkg.attachments();
                for (const uid of attachments.keys()) {
                    const contents = attachments.get(uid);
                    if (!contents || !contents.length) continue;

                    for (const content of contents) {
                        const hash = await pkg.hash(content._attributes.zipEntry);
                        const name = path.parse(content._attributes.zipEntry).base;

                        console.log(`ok - uploading: s3://${this.msg.bucket}/attachment/${hash}/${name}`);
                        await s3.send(new PutObjectCommand({
                            Bucket: this.msg.bucket,
                            Key: `attachment/${hash}/${name}`,
                            Body: await pkg.getFile(content._attributes.zipEntry),
                        }));
                    }
                }
            }

            const url = new URL(`/api/profile/feature`, this.msg.api);
            url.searchParams.append('broadcast', String(true));
            const res = await fetch(url, {
                safeUrlAllow: [this.msg.api],
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${this.msg.token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    ...feat,
                    path: `/${pkg.settings.name.replace(/\//g, '')}/`,
                }),
            });

            if (!res.ok) {
                const json = (await res.json()) as { message: string };
                console.error(json.message);
            } else {
                const feature = await res.json() as ProfileFeature;
                await createImportResult(this.msg, {
                    name: feat.id as string,
                    type: 'Feature',
                    type_id: String(feature.id),
                });
            }
        }

        const files = Array.from(await pkg.files());
        const indexes = [];
        const isRootGeodatabase = files.some(file => file === 'gdb')
            && files.some(file => !file.includes('/') && path.extname(file).toLowerCase() === '.gdbtable');
        const geodatabaseRoots = new Set<string>();
        for (const file of files) {
            const parts = file.split('/');
            const rootIndex = parts.findIndex(part => path.extname(part).toLowerCase() === '.gdb');
            if (rootIndex !== -1) geodatabaseRoots.add(parts.slice(0, rootIndex + 1).join('/'));
        }

        if (isRootGeodatabase) {
            const geodatabaseName = `${path.parse(local.name).name}.gdb`;
            const geodatabasePath = path.resolve(pkg.path, geodatabaseName);
            fs.symlinkSync(path.resolve(pkg.path, './raw/'), geodatabasePath, 'dir');

            await this.processFile(local, {
                id: randomUUID(),
                tmpdir: pkg.path,
                ext: '.gdb',
                name: geodatabaseName,
                raw: geodatabasePath,
            });
        }

        for (const root of geodatabaseRoots) {
            await this.processFile(local, {
                id: randomUUID(),
                tmpdir: pkg.path,
                ext: '.gdb',
                name: path.basename(root),
                raw: path.resolve(pkg.path, './raw/', root),
            });
        }

        const shapefileBases = new Set(
            files
                .filter(file => path.parse(file).ext.toLowerCase() === '.shp')
                .map((file) => {
                    const parsed = path.parse(file);
                    return parsed.dir ? path.join(parsed.dir, parsed.name) : parsed.name;
                }),
        );

        for (const file of files) {
            if (isRootGeodatabase) continue;
            if (Array.from(geodatabaseRoots).some(root => file === root || file.startsWith(`${root}/`))) continue;

            const { dir, ext, base, name } = path.parse(file);
            const extLower = ext.toLowerCase();
            const fileBase = dir ? path.join(dir, name) : name;

            if (base !== 'MANIFEST.xml' && extLower === '.xml') {
                indexes.push(file);
            } else {
                if (base === 'MANIFEST.xml') continue;
                if (['.png', '.svg', '.xml'].includes(extLower)) continue;
                if (SHAPEFILE_SIDECAR_EXTENSIONS.has(extLower) && shapefileBases.has(fileBase)) continue;

                const raw = path.resolve(pkg.path, './raw/', file);

                if (['.zip', '.kmz'].includes(extLower) && !(await isZipFile(raw))) {
                    throw new Error(`Package content '${base}' is not a valid ZIP archive`);
                }

                await this.processFile({
                    id: randomUUID(),
                    tmpdir: pkg.path,
                    ext: extLower,
                    name: base,
                    raw,
                });
            }
        }

        if (indexes.length) {
            for (const index of indexes) {
                await this.processIndex(pkg, index);
            }
        }

        // We disable parser cleanup until now so a .gdb conversion can retain
        // the original archive as its source profile asset.
        fs.unlinkSync(local.raw);
        await pkg.destroy();
    }

    /**
     * Processes a file upload for a user profile asset.
     *
     * @param local - Local File Information Object
     */
    async processFile(
        local: LocalMessage,
        transformLocal: LocalMessage = local,
    ): Promise<void> {
        if (local.ext.toLowerCase() === '.gpx') {
            return await this.processGPX(local);
        }

        if (local.ext.toLowerCase() === '.xml') {
            try {
                const xml = fs.readFileSync(local.raw, 'utf-8');
                Basemap.parse(xml);

                return await this.processBasemap(xml);
            } catch (err) {
                console.error('Basemap Error: ' + err);
            }
        }

        console.log(`Import: ${this.msg.job.id} - uploading profile asset`);

        const s3 = s3client();

        const id = randomUUID();

        const geouploader = new Upload({
            client: s3,
            params: {
                Bucket: this.msg.bucket,
                Key: `profile/${this.msg.job.username}/${id}${local.ext}`,
                Body: readStream(local.raw),
            },
        });

        await geouploader.done();

        const res = await fetch(new URL(`/api/profile/asset`, this.msg.api), {
            safeUrlAllow: [this.msg.api],
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.msg.token}`,
            },
            body: JSON.stringify({
                id,
                // It is important that the ext of the name is the same as the uploaded file
                // local.ext is always lowercase - normalize the name ext to match the S3 key
                name: path.parse(local.name).name + local.ext,
                // TODO Use Data Package Prefix
                path: '/',
            }),
        });

        if (!res.ok) throw new Error(await res.text());

        const asset = await res.json() as Asset;

        await createImportResult(this.msg, {
            name: asset.name,
            type: 'Asset',
            type_id: asset.id,
        });

        const transformer = new DataTransform(
            this.msg,
            transformLocal,
            asset,
        );

        await transformer.run();
    }

    /**
     * Imports a GPX file as CoT features that are saved to the user's profile and broadcast
     * to their connected clients - Tracks & Routes become TAK Routes, Waypoints become Points
     *
     * @param local - Local File Information Object
     */
    async processGPX(local: LocalMessage): Promise<void> {
        const folder = path.parse(local.name).name.replace(/\//g, '');

        let imported = 0;

        for (const feat of gpxGen(fs.readFileSync(local.raw, 'utf-8'))) {
            const { coordinateProperties: _coordinateProperties, links: _links, ...properties } = feat.properties ?? {};

            const geometries: Array<Point | LineString> = feat.geometry.type === 'MultiLineString'
                ? feat.geometry.coordinates.map(coordinates => ({ type: 'LineString', coordinates }))
                : [feat.geometry];

            for (const [i, geometry] of geometries.entries()) {
                const norm = await CoTParser.normalize_geojson({
                    id: randomUUID(),
                    type: 'Feature',
                    properties,
                    geometry,
                });

                const name = typeof properties.name === 'string' && properties.name ? properties.name : folder;
                norm.properties.callsign = geometries.length > 1 ? `${name} (${i + 1})` : name;

                for (const key of ['desc', 'cmt']) {
                    const value = properties[key];
                    if (typeof value === 'string' && value) {
                        norm.properties.remarks = value;
                        break;
                    }
                }

                if (geometry.type === 'LineString') {
                    norm.properties.type = 'b-m-r';
                    norm.properties.how = 'm-g';
                }

                const url = new URL(`/api/profile/feature`, this.msg.api);
                url.searchParams.append('broadcast', String(true));
                const res = await fetch(url, {
                    safeUrlAllow: [this.msg.api],
                    method: 'PUT',
                    headers: {
                        'Authorization': `Bearer ${this.msg.token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        ...norm,
                        path: `/${folder}/`,
                    }),
                });

                if (!res.ok) {
                    console.error(await res.text());
                    continue;
                }

                const feature = await res.json() as ProfileFeature;
                await createImportResult(this.msg, {
                    name: norm.properties.callsign,
                    type: 'Feature',
                    type_id: String(feature.id),
                });

                imported++;
            }
        }

        if (!imported) throw new Error(`No Tracks, Routes or Waypoints could be imported from ${local.name}`);
    }

    /**
     * XML Files are typeically TAK Native documents describing how to import data into TAK
     * This function processes the XML file, determines the type and processes it accordingly
     *
     * @param dp    - The DataPackage container
     * @param file  - The file path of the XML document
     */
    async processIndex(
        pkg: DataPackage,
        file: string,
    ): Promise<void> {
        const xml = (await pkg.getFileBuffer(file)).toString();

        await this.processIconset(xml, pkg);
        await this.processBasemap(xml);
    }

    async processIconset(
        xml: string,
        pkg: DataPackage,
    ): Promise<void> {
        try {
            const iconset = Iconset.parse(xml);

            const check = await fetch(new URL(`/api/iconset/${segment(iconset.uid)}`, this.msg.api), {
                safeUrlAllow: [this.msg.api],
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${this.msg.token}`,
                },
            });

            if (check.status === 200) {
                throw new Error(`Iconset ${iconset.name} (${iconset.uid}) already exists`);
            }

            const iconset_req = await fetch(new URL(`/api/iconset`, this.msg.api), {
                safeUrlAllow: [this.msg.api],
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.msg.token}`,
                },
                body: JSON.stringify(iconset.to_json()),
            });

            if (!iconset_req.ok) throw new Error(await iconset_req.text());

            await createImportResult(this.msg, {
                name: iconset.name,
                type: 'Iconset',
                type_id: iconset.uid,
            });

            // Someone decided that the icon name should be the name without the folder prefix
            // This was a dumb idea and this code tries to match 1:1 without the prefix
            if (pkg) {
                const files = await pkg.files();
                const lookup = new Map();

                for (const file of files) {
                    if (!['.png', '.svg'].includes(path.parse(file).ext)) {
                        continue;
                    }

                    lookup.set(path.parse(file).base, file);
                }

                const icon_url = new URL(`/api/iconset/${segment(iconset.uid)}/icon`, this.msg.api);
                icon_url.searchParams.append('regen', 'false');

                for (const icon of iconset.icons()) {
                    const ext = path.parse(icon.name).ext;

                    let prefix = 'data:';
                    if (ext === '.png') {
                        prefix += 'image/png;base64,';
                    } else if (ext === '.svg') {
                        prefix += 'image/svg+xml;base64,';
                    } else {
                        console.warn(`Iconset ${iconset.name} (${iconset.uid}) - Unsupported icon type for ${icon.name}: ${ext}`);
                        continue;
                    }

                    const icon_req = await fetch(icon_url, {
                        safeUrlAllow: [this.msg.api],
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${this.msg.token}`,
                        },
                        body: JSON.stringify({
                            name: lookup.get(icon.name),
                            path: `${iconset.uid}/${lookup.get(icon.name)}`,
                            type2525b: icon.type2525b || null,
                            data: `${prefix}${(await pkg.getFileBuffer(lookup.get(icon.name))).toString('base64')}`,
                        }),
                    });

                    if (!icon_req.ok) console.error(await icon_req.text());
                }

                const regen_req = await fetch(new URL(`/api/iconset/${segment(iconset.uid)}/regen`, this.msg.api), {
                    safeUrlAllow: [this.msg.api],
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${this.msg.token}`,
                    },
                });

                if (!regen_req.ok) console.error(`Iconset ${iconset.name} (${iconset.uid}) - Failed to regenerate spritesheet: ${await regen_req.text()}`);
            }
        } catch (err) {
            console.log(`Import: ${this.msg.job.id} - Is not an Iconset:`, err instanceof Error ? err.message : String(err));
        }
    }

    async processBasemap(
        xml: string,
    ): Promise<void> {
        try {
            const basemap = Basemap.parse(xml);
            const json = basemap.to_json();
            const format = this.normalizeBasemapFormat(json.tileType);

            const basemap_req = await fetch(new URL(`/api/basemap`, this.msg.api), {
                safeUrlAllow: [this.msg.api],
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.msg.token}`,
                },
                body: JSON.stringify({
                    name: json.name,
                    url: json.url,
                    minzoom: json.minZoom,
                    maxzoom: json.maxZoom,
                    protocol: 'zxy',
                    format,
                }),
            });

            if (!basemap_req.ok) {
                console.error(await basemap_req.text());
            } else {
                const prod = await basemap_req.json() as BasemapResponse;

                await createImportResult(this.msg, {
                    name: prod.name,
                    type: 'Basemap',
                    type_id: String(prod.id),
                });
            }
        } catch (err) {
            console.log(`Import: ${this.msg.job.id} - Is not a Basemap:`, err instanceof Error ? err.message : String(err));
        }
    }
}
