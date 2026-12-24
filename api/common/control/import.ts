import Config from '../config.js';
import Err from '@openaddresses/batch-error';
import path from 'node:path';
import S3 from '../aws/s3.js';
import { Static } from '@sinclair/typebox';
import type { HubClient } from '../hub/index.js';
import type { ImportResponse } from '../types.js';
import type { Denied } from './model.js';

// Import control runs on both sides (connection pool ingest + routes), so it
// accepts either config class - anything carrying the base Config plus a hub
export type HubConfig = Config & { hub: HubClient };
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Json } from '@openaddresses/batch-generic';
import { Import_Status } from '../enums.js';
import { sendPush, PagingPriority } from '../paging.js';
import TAKServerControl from './takserver.js';
import { AuthUser } from '../auth.js';
import type { AuthResource } from '../auth.js';
import { isOwner, isOwnerOrAdmin } from '../access.js';

export enum ImportSourceEnum {
    UPLOAD = 'Upload',
    MISSION = 'Mission',
    PACKAGE = 'Package',
}

export enum ImportResultTypeEnum {
    FEATURE = 'Feature',
    ASSET = 'Asset',
    ICONSET = 'Iconset',
    BASEMAP = 'Basemap',
}

export default class ImportControl {
    config: HubConfig;

    constructor(config: HubConfig) {
        this.config = config;
    }

    /** An Import is open to the user that created it and System Admins - an Import token only ever reaches its own Import */
    canAccess(auth: AuthUser | AuthResource, imported: { username: string }): boolean {
        return !(auth instanceof AuthUser) || isOwnerOrAdmin(auth, imported);
    }

    /** Only the user that created an Import may upload to it or change its status */
    ensureOwner(auth: AuthUser | AuthResource, imported: { username: string }): void {
        if (auth instanceof AuthUser && !isOwner(auth, imported)) {
            throw new Err(400, null, 'You did not create this import');
        }
    }

    async from(auth: AuthUser | AuthResource, id: string, denied?: Denied): Promise<Static<typeof ImportResponse>> {
        const imported = await this.config.models.Import.augmented_from(id);

        if (!this.canAccess(auth, imported)) {
            throw new Err(denied?.status ?? 400, null, denied?.message ?? 'You did not create this import');
        }

        return imported;
    }

    async fromOwned(auth: AuthUser | AuthResource, id: string): Promise<Static<typeof ImportResponse>> {
        const imported = await this.config.models.Import.augmented_from(id);

        this.ensureOwner(auth, imported);

        return imported;
    }

    async fromUnchecked(id: string): Promise<Static<typeof ImportResponse>> {
        return await this.config.models.Import.augmented_from(id);
    }

    async fail(id: string, error: unknown): Promise<void> {
        await this.config.models.Import.commit(id, {
            status: Import_Status.FAIL,
            error: error instanceof Error ? error.message : String(error),
            updated: sql`Now()`,
        });
    }

    async create(body: {
        username: string;
        name: string;
        source?: ImportSourceEnum;
        source_id?: string;
        config?: Json;
    }): Promise<Static<typeof ImportResponse>> {
        const imp = await this.config.models.Import.generate({
            id: crypto.randomUUID(),
            name: body.name,
            username: body.username,
            status: 'Empty',
            source: body.source || ImportSourceEnum.UPLOAD,
            source_id: body.source_id,
            config: body.config,
        });

        // Both Package and Mission Imports fetch from the File API
        if (body.source === ImportSourceEnum.PACKAGE || body.source === ImportSourceEnum.MISSION) {
            const api = await new TAKServerControl(this.config).asUser(body.username);

            if (!body.source_id) throw new Error('Source ID Must be set for Package Import Source');
            const file = await api.Files.download(body.source_id);

            const { ext } = path.parse(body.name);

            // The ext in the name is currently used to obtain the file, assume a data package if not set
            if (path.parse(imp.name).ext === '') {
                imp.name = `${imp.name}${ext}`;
            }

            try {
                await S3.put(`import/${imp.id}${ext}`, file);

                await this.config.models.Import.commit(imp.id, {
                    name: imp.name,
                    status: 'Pending',
                });
            } catch (err) {
                file.resume();
                await this.fail(imp.id, err);
                throw err;
            }
        }

        return {
            ...imp,
            results: [],
        };
    }

    async update(
        id: string,
        body: {
            status?: Import_Status;
            error?: string;
        },
    ): Promise<Static<typeof ImportResponse>> {
        const imported = await this.config.models.Import.augmented_from(id);

        if (body.status && [Import_Status.EMPTY, Import_Status.PENDING].includes(body.status)) {
            throw new Err(400, null, `Cannot set status to ${body.status}`);
        } else if (body.status === Import_Status.RUNNING && imported.status === Import_Status.RUNNING) {
            throw new Err(400, null, `Cannot set status to running on an import that is already running`);
        }

        const new_import = await this.config.models.Import.commit(id, {
            ...body,
            updated: sql`Now()`,
        });

        const response = {
            ...new_import,
            results: imported.results,
        };

        if (body.status === Import_Status.FAIL || body.status === Import_Status.SUCCESS) {
            this.config.hub.wsNotify(imported.username, {
                type: 'import',
                properties: response,
            }).catch((err) => {
                console.error(`Error: Failed to send import event to clients of ${imported.username}:`, err);
            });

            sendPush(this.config, imported.username, {
                title: body.status === Import_Status.SUCCESS ? 'Import Complete' : 'Import Failed',
                body: `${imported.name} has been updated to status: ${body.status}`,
                url: `/menu/imports/${imported.id}`,
                priority: PagingPriority.ROUTINE,
            }).catch((err) => {
                console.error(`Error: Failed to push import notification to ${imported.username}:`, err);
            });
        }

        return response;
    }

    async retry(id: string): Promise<Static<typeof ImportResponse>> {
        const imported = await this.config.models.Import.augmented_from(id);

        if (imported.status !== Import_Status.FAIL) {
            throw new Err(400, null, 'Only failed imports can be retried');
        }

        await this.config.models.ImportResult.delete(sql`import = ${id}`);

        const new_import = await this.config.models.Import.commit(id, {
            status: Import_Status.PENDING,
            error: null,
            updated: sql`Now()`,
        });

        return {
            ...new_import,
            results: [],
        };
    }

    async delete(id: string): Promise<void> {
        const imported = await this.config.models.Import.from(id);

        const ext = path.parse(imported.name).ext;
        await S3.del(`import/${imported.id}${ext}`);

        await this.config.models.Import.delete(id);
    }
}
