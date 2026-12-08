import fs from 'node:fs';
import readline from 'node:readline';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import type { Message, LocalMessage, Asset, AssetNode } from './types.ts';
import s3client from './s3.ts';
import { Upload } from '@aws-sdk/lib-storage';
import path from 'node:path';

import Tippecanoe from './tippecanoe.ts';
import { countFeatures, run } from './utils.ts';
import { buildSearchDatabase } from './search.ts';
import { isPMTiles } from './sniff.ts';

// Formats
import KML from './transforms/kml.ts';
import Translate from './transforms/translate.ts';
import GeoJSON from './transforms/geojson.ts';
import MBTiles from './transforms/mbtiles.ts';
import Shapefile from './transforms/shapefile.ts';
import Geodatabase from './transforms/geodatabase.ts';
import { createImportResult } from './api.ts';
import { fetch } from '@tak-ps/node-safeurl';

const FORMATS = [KML, Translate, GeoJSON, MBTiles, Shapefile, Geodatabase];
const formats = new Map();

// TODO load all conversion files from a directory
for (const format of FORMATS) {
    const config = format.register();
    for (const input of config.inputs) {
        if (formats.has(input)) throw new Error('Input is already defined');
        formats.set(input, format);
    }
}

export default class DataTransform {
    msg: Message;
    local: LocalMessage;
    asset: Asset;

    constructor(
        msg: Message,
        local: LocalMessage,
        asset: Asset,
    ) {
        this.msg = msg;
        this.local = local;
        this.asset = asset;
    }

    async run() {
        const s3 = s3client();

        if (!formats.has(this.local.ext)) {
            throw new Error(`Unsupported Input Format: '${this.local.name}' (${this.local.ext || 'no extension'})`);
        }

        const convert = new (formats.get(this.local.ext))(this.msg, this.local);

        const conversion = await convert.convert();
        const artifacts: Array<{ ext: string }> = this.asset.artifacts.map((a: { ext: string }) => ({ ext: a.ext }));

        const createAssetTree = async (parentId: string, node: AssetNode): Promise<void> => {
            const childId = randomUUID();
            const uploader = new Upload({
                client: s3,
                params: {
                    Bucket: this.msg.bucket,
                    Key: `profile/${this.msg.job.username}/${childId}${node.ext}`,
                    Body: fs.createReadStream(node.path),
                },
            });

            await uploader.done();

            const res = await fetch(new URL(`/api/profile/asset`, this.msg.api), {
                safeUrlAllow: [this.msg.api],
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
                },
                body: JSON.stringify({
                    id: childId,
                    name: `${path.parse(node.name).name}${node.ext}`,
                    parent: parentId,
                    path: '/',
                    artifacts: [{ ext: node.ext }],
                }),
            });

            if (!res.ok) {
                throw new Error(`Failed to create child asset: ${await res.text()}`);
            }

            for (const child of node.children ?? []) {
                await createAssetTree(childId, child);
            }
        };

        if (conversion.icons && conversion.icons.size > 0) {
            console.error('ok - Creating Iconset');

            const iconset = randomUUID();

            const iconsetRes = await fetch(new URL(`/api/iconset`, this.msg.api), {
                safeUrlAllow: [this.msg.api],
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
                },
                body: JSON.stringify({
                    uid: iconset,
                    version: 1,
                    name: `${this.msg.job.name} Icons`,
                    internal: true,
                    scope: 'user',

                }),
            });

            const iconNameMap = new Map<string, string>();

            if (!iconsetRes.ok) {
                console.error(`err - Failed to create iconset: ${await iconsetRes.text()}`);
            } else {
                await createImportResult(this.msg, {
                    name: `${this.msg.job.name} Icons`,
                    type: 'Iconset',
                    type_id: iconset,
                });

                for (const icon of conversion.icons) {
                    const url = new URL(`/api/iconset/${iconset}/icon`, this.msg.api);
                    url.searchParams.append('regen', 'false');

                    if (icon.name.startsWith('http')) {
                        const iconUrl = new URL(icon.name);

                        const name = path.parse(iconUrl.pathname).name + '.png';

                        // If URLs are like example.com/icon.png?v=123 we need to randomize the name
                        if (!name || iconUrl.searchParams.size !== 0) {
                            const rando = randomUUID();
                            iconNameMap.set(icon.name, rando);
                            icon.name = rando + '.png';
                        } else {
                            iconNameMap.set(icon.name, name);
                            icon.name = name;
                        }
                    }

                    const iconRes = await fetch(url, {
                        safeUrlAllow: [this.msg.api],
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
                        },
                        body: JSON.stringify({
                            name: icon.name,
                            data: icon.data,
                        }),
                    });

                    if (!iconRes.ok) {
                        console.error(`err - Failed to upload icon: ${await iconRes.text()}`);
                    }
                }

                const regen = await fetch(new URL(`/api/iconset/${iconset}/regen`, this.msg.api), {
                    safeUrlAllow: [this.msg.api],
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
                    },
                });

                if (!regen.ok) {
                    throw new Error(`Failed to update asset: ${await regen.text()}`);
                }

                const res = await fetch(new URL(`/api/profile/asset/${this.asset.id}`, this.msg.api), {
                    safeUrlAllow: [this.msg.api],
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
                    },
                    body: JSON.stringify({ iconset }),
                });

                if (!res.ok) {
                    throw new Error(`Failed to update asset: ${await res.text()}`);
                } else {
                    this.asset = await res.json() as Asset;
                }
            }

            // Iterate over features and prefix with Iconset UID
            // Do it as a stream to ensure memory efficiency
            if (path.parse(conversion.asset).ext === '.geojsonld') {
                const tmpAsset = path.resolve(this.local.tmpdir, randomUUID() + '.geojsonld');
                const readStream = fs.createReadStream(conversion.asset);
                const writeStream = fs.createWriteStream(tmpAsset);

                const rl = readline.createInterface({
                    input: readStream,
                    crlfDelay: Infinity,
                });

                for await (const line of rl) {
                    if (!line.trim()) continue;
                    const feat = JSON.parse(line);
                    if (feat.properties && feat.properties.icon) {
                        if (iconNameMap.has(feat.properties.icon)) {
                            feat.properties.icon = iconNameMap.get(feat.properties.icon);
                        }

                        // Remove File Extension from icon name - but retain path/directory
                        feat.properties.icon = iconset + ':' + feat.properties.icon.replace(/(\.[^/.]+)$/, '');
                    }

                    writeStream.write(JSON.stringify(feat) + '\n');
                }

                await new Promise((resolve) => {
                    writeStream.end(resolve);
                });

                fs.renameSync(tmpAsset, conversion.asset);
            }
        }

        if (path.parse(conversion.asset).ext === '.geojsonld') {
            const geouploader = new Upload({
                client: s3,
                params: {
                    Bucket: this.msg.bucket,
                    Key: `profile/${this.msg.job.username}/${this.asset.id}.geojsonld`,
                    Body: fs.createReadStream(conversion.asset),
                },
            });
            await geouploader.done();

            artifacts.push({ ext: '.geojsonld' });

            const parquetPath = path.resolve(this.local.tmpdir, path.parse(conversion.asset).name + '.parquet');
            console.log(`ok - converting ${conversion.asset} to GeoParquet`);
            run('gdal', [
                'vector', 'convert',
                '--overwrite',
                '--input-format', 'GeoJSONSeq',
                '--output-format', 'Parquet',
                conversion.asset,
                parquetPath,
            ]);

            const parquetuploader = new Upload({
                client: s3,
                params: {
                    Bucket: this.msg.bucket,
                    Key: `profile/${this.msg.job.username}/${this.asset.id}.parquet`,
                    Body: fs.createReadStream(parquetPath),
                },
            });
            await parquetuploader.done();

            artifacts.push({ ext: '.parquet' });

            const res = await fetch(new URL(`/api/profile/asset/${this.asset.id}`, this.msg.api), {
                safeUrlAllow: [this.msg.api],
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
                },
                body: JSON.stringify({ artifacts }),
            });

            if (!res.ok) {
                throw new Error(`Failed to update asset: ${await res.text()}`);
            } else {
                this.asset = await res.json() as Asset;
            }

            console.log(`ok - building search database ${conversion.asset}`);
            const searchPath = path.resolve(this.local.tmpdir, path.parse(conversion.asset).name + '.duckdb');
            await buildSearchDatabase(conversion.asset, searchPath, this.local.tmpdir);

            const searchuploader = new Upload({
                client: s3,
                params: {
                    Bucket: this.msg.bucket,
                    Key: `profile/${this.msg.job.username}/${this.asset.id}.duckdb`,
                    Body: fs.createReadStream(searchPath),
                },
            });
            await searchuploader.done();

            artifacts.push({ ext: '.duckdb' });
            const searchRes = await fetch(new URL(`/api/profile/asset/${this.asset.id}`, this.msg.api), {
                safeUrlAllow: [this.msg.api],
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
                },
                body: JSON.stringify({ artifacts }),
            });

            if (!searchRes.ok) {
                throw new Error(`Failed to update asset: ${await searchRes.text()}`);
            } else {
                this.asset = await searchRes.json() as Asset;
            }

            const tp = new Tippecanoe();

            // Check for zero features before tiling
            const featureCount = await countFeatures(conversion.asset);
            if (featureCount === 0) {
                throw new Error(`No features found in ${conversion.asset}. Cannot create tileset.`);
            }
            console.log(`Found ${featureCount} features to tile`);

            console.log(`ok - tiling ${conversion.asset}`);
            await tp.tile(
                fs.createReadStream(conversion.asset),
                path.resolve(this.local.tmpdir, path.parse(conversion.asset).name + '.pmtiles'), {
                    std: true,
                    quiet: true,
                    name: this.msg.job.name,
                    description: 'Automatically Converted by @tak-ps/etl',
                    layer: 'out',
                    force: true,
                    limit: {
                        features: false,
                        size: false,
                    },
                    zoom: {
                        min: 0,
                        base: 6,
                        max: 14,
                    },
                },
            );
        } else {
            console.log(`ok - converting ${conversion.asset}`);
            const pmout = run('pmtiles', ['convert', conversion.asset, path.resolve(this.local.tmpdir, path.parse(conversion.asset).name + '.pmtiles')]);
            console.log(pmout);

            console.log(`ok - converted: ${path.resolve(this.local.tmpdir, path.parse(conversion.asset).name + '.pmtiles')}`);
        }

        for (const childNode of conversion.children ?? []) {
            await createAssetTree(this.asset.id, childNode);
        }

        // Validate PMTiles format before uploading
        const pmtilesPath = path.resolve(this.local.tmpdir, path.parse(conversion.asset).name + '.pmtiles');
        if (!await isPMTiles(pmtilesPath)) {
            throw new Error(`Invalid PMTiles file: ${pmtilesPath}. The file does not have a valid PMTiles magic number.`);
        }
        console.log(`Validated PMTiles format for ${pmtilesPath}`);

        const pmuploader = new Upload({
            client: s3,
            params: {
                Bucket: this.msg.bucket,
                Key: `profile/${this.msg.job.username}/${this.asset.id}.pmtiles`,
                Body: fs.createReadStream(pmtilesPath),
            },
        });

        await pmuploader.done();

        artifacts.push({ ext: '.pmtiles' });
        const res = await fetch(new URL(`/api/profile/asset/${this.asset.id}`, this.msg.api), {
            safeUrlAllow: [this.msg.api],
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${jwt.sign({ access: 'user', email: this.msg.job.username }, this.msg.secret)}`,
            },
            body: JSON.stringify({ artifacts }),
        });

        if (!res.ok) {
            throw new Error(`Failed to update asset: ${await res.text()}`);
        } else {
            this.asset = await res.json() as Asset;
        }
    }
}
