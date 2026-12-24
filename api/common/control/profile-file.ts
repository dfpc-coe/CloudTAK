import Err from '@openaddresses/batch-error';
import type { InferSelectModel } from 'drizzle-orm';
import type Config from '../config.js';
import type { ProfileFile } from '../schema.js';
import S3 from '../aws/s3.js';
import IconsetControl from './iconset.js';
import { userChannels } from './tak-channels.js';
import type { Static } from '@sinclair/typebox';
import type { ProfileFileResponse } from '../types.js';
import { isOwner } from '../access.js';
import type { Requester } from '../access.js';
import type { Denied } from './model.js';

export default class ProfileFileControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    /** A File the user owns or that is shared with one of their active channels */
    async from(user: Requester, id: string): Promise<Static<typeof ProfileFileResponse>> {
        const file = await this.config.models.ProfileFile.augmented_from(id);

        await this.ensureReadPermission(file, user.email);

        return file;
    }

    /** Only its owner may change a File - System Admins included */
    async fromOwned(
        user: Requester,
        id: string,
        denied: Denied = { status: 403, message: 'You do not have permission to modify this asset' },
    ): Promise<InferSelectModel<typeof ProfileFile>> {
        const file = await this.config.models.ProfileFile.from(id);

        if (!isOwner(user, file)) throw new Err(denied.status, null, denied.message);

        return file;
    }

    async fromUnchecked(id: string): Promise<InferSelectModel<typeof ProfileFile>> {
        return await this.config.models.ProfileFile.from(id);
    }

    async ensureReadPermission(file: { username: string; channels?: Array<number | bigint> | null }, email: string): Promise<void> {
        if (file.username === email) return;

        const fileChannels = (file.channels || []).map(channel => Number(channel));
        if (fileChannels.length === 0) {
            throw new Err(403, null, 'You do not have permission to view this asset');
        }

        const activeChannels = await userChannels(this.config, email);

        if (!fileChannels.some(channel => activeChannels.has(channel))) {
            throw new Err(403, null, 'You do not have permission to view this asset');
        }
    }

    async ensureParentPermission(parentId: string, email: string, childId?: string): Promise<void> {
        const visited = new Set(childId ? [childId] : []);
        let currentParentId: string | null = parentId;

        while (currentParentId) {
            const parent = await this.config.models.ProfileFile.from(currentParentId);
            if (parent.username !== email) {
                throw new Err(403, null, 'You do not have permission to attach this asset to the requested parent');
            } else if (visited.has(parent.id)) {
                throw new Err(400, null, 'Profile asset parent relationships cannot contain cycles');
            }

            visited.add(parent.id);
            currentParentId = parent.parent;
        }
    }

    /** Delete a File and its descendants along with their stored objects and an internal Iconset nothing else uses */
    async delete(file: InferSelectModel<typeof ProfileFile>, email: string): Promise<void> {
        const files = [file, ...await this.config.models.ProfileFile.descendants(file.id)];

        await this.config.models.ProfileFile.delete(file.id);

        if (file.iconset) {
            await new IconsetControl(this.config).deleteUnused(file.iconset, email);
        }

        await Promise.all(files.map(child => S3.del(`profile/${child.username}/${child.id}`, {
            recurse: true,
        })));
    }
}
