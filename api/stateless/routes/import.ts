import ImportControl, { ImportSourceEnum, ImportResultTypeEnum } from '../../common/control/import.js';
import ProfileOverlayControl from '../../common/control/profile-overlay.js';
import ConnectionEvents, { ConnectionEventDataType, ConnectionEventAction } from '../lib/connection-events.js';
import { profileAssetTileJSON } from '../lib/tilejson.js';
import { Type } from '@sinclair/typebox';
import path from 'node:path';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import { Param } from '@openaddresses/batch-generic';
import { Busboy } from '@fastify/busboy';
import type ConfigStateless from '../config.js';
import S3 from '../../common/aws/s3.js';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import Auth, { AuthResourceAccess, AuthUser } from '../../common/auth.js';
import { ImportResponse, ImportResult, StandardResponse } from '../../common/types.js';
import { Import_Status } from '../../common/enums.js';
import { Import } from '../../common/schema.js';
import * as Default from '../lib/constants.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const importControl = new ImportControl(config);
    const overlayControl = new ProfileOverlayControl(config);

    await schema.get('/import', {
        name: 'List Imports',
        group: 'Import',
        description: 'List Imports',
        query: Type.Object({
            limit: Default.Limit,
            impersonate: Type.Optional(Type.Union([
                Type.Boolean({ description: 'List all of the given resource, regardless of ACL' }),
                Type.String({ description: 'Filter the given resource by a given username' }),
            ])),
            page: Default.Page,
            filter: Default.Filter,
            order: Default.Order,
            status: Type.Optional(Type.Enum(Import_Status)),
            sort: Type.String({
                default: 'created',
                enum: Object.keys(Import),
            }),
            source: Type.Optional(Type.Enum(ImportSourceEnum)),
            source_id: Type.Optional(Type.String()),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(ImportResponse),
        }),
        security: Auth.security({ resources: [AuthResourceAccess.IMPORT] }),
    }, async (req, res) => {
        try {
            let list;

            if (req.query.impersonate) {
                await Auth.as_user(config, req, { admin: true });

                const impersonate: string | null = req.query.impersonate === true ? null : req.query.impersonate;

                list = await config.models.Import.augmented_list({
                    limit: req.query.limit,
                    page: req.query.page,
                    order: req.query.order,
                    sort: req.query.sort,
                    where: sql`
                        (${impersonate}::TEXT IS NULL OR username = ${impersonate}::TEXT)
                        AND (${Param(req.query.status)}::TEXT IS NULL OR ${Param(req.query.status)}::TEXT = status)
                        AND (${Param(req.query.source)}::TEXT IS NULL OR ${Param(req.query.source)}::TEXT = source)
                        AND (${Param(req.query.source_id)}::TEXT IS NULL OR ${Param(req.query.source_id)}::TEXT = source_id)
                        AND (
                            ${Param(req.query.filter)}::TEXT IS NULL
                            OR ${Param(req.query.filter)}::TEXT = ''
                            OR ${Param(req.query.filter)}::TEXT ~* name
                        )
                    `,
                });
            } else {
                const auth = await Auth.is_auth(config, req);

                const username = auth instanceof AuthUser ? auth.email : null;

                list = await config.models.Import.augmented_list({
                    limit: req.query.limit,
                    page: req.query.page,
                    order: req.query.order,
                    sort: req.query.sort,
                    where: sql`
                        (${Param(username)}::TEXT IS NULL OR username = ${username}::TEXT)
                        AND (${Param(req.query.status)}::TEXT IS NULL OR ${Param(req.query.status)}::TEXT = status)
                        AND (${Param(req.query.source)}::TEXT IS NULL OR ${Param(req.query.source)}::TEXT = source)
                        AND (${Param(req.query.source_id)}::TEXT IS NULL OR ${Param(req.query.source_id)}::TEXT = source_id)
                        AND (
                            ${Param(req.query.filter)}::TEXT IS NULL
                            OR ${Param(req.query.filter)}::TEXT = ''
                            OR ${Param(req.query.filter)}::TEXT ~* name
                        )
                    `,
                });
            }

            res.json(list);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/import', {
        name: 'Import',
        group: 'Import',
        description: 'Import an unknown asset into the imports manager',
        body: Type.Object({
            name: Default.NameField,
            source: Type.Optional(Type.Enum(ImportSourceEnum)),
            source_id: Type.Optional(Type.String()),
            config: Type.Optional(Type.Any()),
        }),
        res: ImportResponse,
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const imp = await importControl.create({
                ...req.body,
                username: user.email,
            });

            res.json(imp);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.put('/import/:import', {
        name: 'Import',
        group: 'Import',
        params: Type.Object({
            import: Type.String(),
        }),
        description: 'Import an asset into a previously configured import container',
        body: {
            'multipart/form-data': true,
        },
        res: ImportResponse,
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const contentType = req.headers['content-type'];

            if (!contentType || !contentType.startsWith('multipart/form-data')) {
                throw new Err(400, null, 'Unsupported Content-Type');
            }

            const imported = await config.models.Import.augmented_from(req.params.import);

            if (imported.status !== Import_Status.EMPTY) throw new Err(400, null, 'An asset is already associated with this import');
            if (imported.username !== user.email) throw new Err(400, null, 'You did not create this import');

            const bb = new Busboy({
                headers: {
                    'content-type': contentType,
                },
                limits: { files: 1 },
            });

            const uploads: Promise<unknown>[] = [];
            bb.on('file', async (fieldname, file, filename) => {
                uploads.push((async function () {
                    const res = {
                        file: filename,
                        ext: path.parse(filename).ext,
                    };

                    try {
                        await S3.put(`import/${imported.id}${res.ext}`, file);

                        await config.models.Import.commit(imported.id, {
                            status: Import_Status.PENDING,
                            error: null,
                        });
                    } catch (err) {
                        file.resume();
                        await importControl.fail(imported.id, err);
                        throw err;
                    }

                    return res;
                })());
            }).on('finish', async () => {
                try {
                    await Promise.all(uploads);
                    // Refetch to get updated status after commit
                    const refetchedImport = await config.models.Import.augmented_from(req.params.import);
                    res.json(refetchedImport);
                } catch (err) {
                    Err.respond(err, res);
                }
            }).on('error', (err: Error) => {
                Err.respond(err, res);
            });

            req.pipe(bb);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.put('/import', {
        name: 'Import',
        group: 'Import',
        description: 'Import up to 5 unknown assets into the imports manager at a time',
        body: {
            'multipart/form-data': true,
        },
        res: Type.Object({
            imports: Type.Array(Type.Object({
                file: Type.String(),
                uid: Type.String(),
                ext: Type.String(),
            })),
        }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const contentType = req.headers['content-type'];

            if (!contentType || !contentType.startsWith('multipart/form-data')) {
                throw new Err(400, null, 'Unsupported Content-Type');
            }

            const bb = new Busboy({
                headers: {
                    'content-type': contentType,
                },
                limits: { files: 5 },
            });

            const uploads: Promise<{
                file: string;
                uid: string;
                ext: string;
            }>[] = [];
            bb.on('file', async (fieldname, file, filename) => {
                uploads.push((async function () {
                    const res = {
                        file: filename,
                        ext: path.parse(filename).ext,
                        uid: crypto.randomUUID(),
                    };

                    // Generate the row in the Empty state so the events worker
                    // (which polls for Pending imports) cannot pick it up before
                    // the S3 object has been fully written. Once the upload is
                    // finished we transition the row to Pending.
                    await config.models.Import.generate({
                        name: res.file,
                        username: user.email,
                        id: res.uid,
                        status: Import_Status.EMPTY,
                    });

                    try {
                        await S3.put(`import/${res.uid}${res.ext}`, file);

                        await config.models.Import.commit(res.uid, {
                            status: Import_Status.PENDING,
                            error: null,
                        });
                    } catch (err) {
                        file.resume();
                        await importControl.fail(res.uid, err);
                        throw err;
                    }

                    return res;
                })());
            }).on('finish', async () => {
                try {
                    res.json({
                        imports: await Promise.all(uploads),
                    });
                } catch (err) {
                    Err.respond(err, res);
                }
            }).on('error', (err: Error) => {
                Err.respond(err, res);
            });

            req.pipe(bb);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/import/:import', {
        name: 'Get Import',
        group: 'Import',
        description: 'Get Import',
        params: Type.Object({
            import: Type.String(),
        }),
        res: ImportResponse,
        security: Auth.security({ resources: [AuthResourceAccess.IMPORT] }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req, {
                resources: [{ access: AuthResourceAccess.IMPORT, id: req.params.import }],
            });

            const imported = await config.models.Import.augmented_from(req.params.import);

            if (auth instanceof AuthUser) {
                const user = auth as AuthUser;
                if (imported.username !== user.email && !user.is_admin()) {
                    throw new Err(400, null, 'You did not create this import');
                }
            }

            res.json(imported);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/import/:import/raw', {
        name: 'Download Import',
        group: 'Import',
        description: 'Download Import File',
        query: Type.Object({
            download: Type.Boolean({
                default: false,
                description: 'Set the Content-Disposition Header',
            }),
            token: Type.Optional(Type.String()),
        }),
        params: Type.Object({
            import: Type.String(),
        }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const imp = await config.models.Import.from(req.params.import);

            if (imp.username !== user.email && !user.is_admin()) {
                throw new Err(403, null, 'You do not have permission to download this import');
            }

            const stream = await S3.get(`import/${req.params.import}${path.parse(imp.name).ext}`);

            if (req.query.download) {
                res.setHeader('Content-Disposition', `attachment; filename="import-${imp.id}-${imp.name}"`);
            }

            stream.pipe(res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/import/:import/result', {
        name: 'Create Result',
        group: 'Import',
        description: 'Create a new Import Result',
        params: Type.Object({
            import: Type.String(),
        }),
        body: Type.Object({
            name: Type.String(),
            type: Type.Enum(ImportResultTypeEnum),
            type_id: Type.String(),
        }),
        res: ImportResult,
        security: Auth.security({ resources: [AuthResourceAccess.IMPORT] }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req, {
                resources: [{ access: AuthResourceAccess.IMPORT, id: req.params.import }],
            });

            const imported = await config.models.Import.augmented_from(req.params.import);

            if (auth instanceof AuthUser) {
                const user = auth as AuthUser;
                if (imported.username !== user.email && !user.is_admin()) {
                    throw new Err(400, null, 'You did not create this import');
                }
            }

            const result = await config.models.ImportResult.generate({
                ...req.body,
                import: req.params.import,
            });

            res.json(result);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/import/:import', {
        name: 'Update Import',
        group: 'Import',
        description: `
            Update Import

            When an Import is marked as successful, each resulting Asset that is Cloud Optimized
            is added to the user's Profile Overlays
        `,
        params: Type.Object({
            import: Type.String(),
        }),
        body: Type.Object({
            status: Type.Optional(Type.Enum(Import_Status)),
            error: Type.Optional(Type.String()),
        }),
        res: ImportResponse,
        security: Auth.security({ resources: [AuthResourceAccess.IMPORT] }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req, {
                resources: [{ access: AuthResourceAccess.IMPORT, id: req.params.import }],
            });

            const imported = await config.models.Import.augmented_from(req.params.import);

            if (auth instanceof AuthUser) {
                const user = auth as AuthUser;
                if (imported.username !== user.email) throw new Err(400, null, 'You did not create this import');
            }

            const response = await importControl.update(req.params.import, req.body);

            if (req.body.status === Import_Status.SUCCESS) {
                for (const result of response.results) {
                    if (result.type !== ImportResultTypeEnum.ASSET) continue;

                    try {
                        const asset = await config.models.ProfileFile.from(result.type_id);
                        if (!asset.artifacts.some(artifact => artifact.ext === '.pmtiles')) continue;

                        const tilejson = await profileAssetTileJSON(config, {
                            email: asset.username,
                            owner: asset.username,
                            asset: asset.id,
                        });

                        const { overlay, created } = await overlayControl.upsert(asset.username, {
                            name: asset.name,
                            mode: 'profile',
                            mode_id: asset.name,
                            url: `/api/profile/asset/${encodeURIComponent(asset.id)}.pmtiles/tile`,
                            iconset: asset.iconset,
                            type: new URL(tilejson.tiles[0]).pathname.endsWith('.mvt') ? 'vector' : 'raster',
                        });

                        ConnectionEvents.broadcast(config, asset.username, ConnectionEvents.event(
                            ConnectionEventDataType.OVERLAY,
                            created ? ConnectionEventAction.CREATE : ConnectionEventAction.UPDATE,
                            overlay.id,
                        ));
                    } catch (err) {
                        console.error(`Error: Failed to add Import ${imported.id} Asset ${result.type_id} as an Overlay:`, err);
                    }
                }
            }

            res.json(response);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/import/:import/retry', {
        name: 'Retry Import',
        group: 'Import',
        description: 'Retry a failed import by resetting its status to Pending',
        params: Type.Object({
            import: Type.String(),
        }),
        res: ImportResponse,
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const imported = await config.models.Import.augmented_from(req.params.import);

            if (imported.username !== user.email && !user.is_admin()) throw new Err(400, null, 'You did not create this import');

            const response = await importControl.retry(req.params.import);

            res.json(response);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/import/:import', {
        name: 'Delete Import',
        group: 'Import',
        description: 'Delete Import',
        params: Type.Object({
            import: Type.String(),
        }),
        res: StandardResponse,
        security: Auth.security({ resources: [AuthResourceAccess.IMPORT] }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req, {
                resources: [{ access: AuthResourceAccess.IMPORT, id: req.params.import }],
            });

            const imported = await config.models.Import.from(req.params.import);

            if (auth instanceof AuthUser) {
                const user = auth as AuthUser;
                if (imported.username !== user.email && !user.is_admin()) {
                    throw new Err(400, null, 'You did not create this import');
                }
            }

            await importControl.delete(req.params.import);

            res.json({
                status: 200,
                message: 'Import Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
