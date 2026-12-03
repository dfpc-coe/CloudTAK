import path from 'node:path';
import Err from '@openaddresses/batch-error';
import type Config from '../config.js';
import { AuthUserAccess } from '../auth.js';
import { userChannels } from './tak-channels.js';
import ProfileOverlayControl from './profile-overlay.js';

export default class IconsetControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    async ensurePermission(iconset: string | null | undefined, email: string): Promise<void> {
        if (iconset === undefined || iconset === null || iconset === '') return;

        const result = await this.config.models.Iconset.from(iconset);
        if (result.username !== email) {
            throw new Err(403, null, `You do not have permission to associate iconset '${iconset}'`);
        }
    }

    /** Readable by the owner, elevated users, or anyone holding a channel a file using the iconset is shared to */
    async ensureReadPermission(
        iconset: { uid: string; username: string | null },
        user: { email: string; access: AuthUserAccess },
    ): Promise<void> {
        if (!iconset.username || iconset.username === user.email || user.access !== AuthUserAccess.USER) return;

        const shared = await this.config.models.Iconset.sharedChannels(iconset.uid);

        if (shared.length) {
            const active = await userChannels(this.config, user.email);
            if (shared.some(channel => active.has(Number(channel)))) return;
        }

        throw new Err(400, null, 'You don\'t have permission to access this resource');
    }

    /** Writable by the owner or elevated users; Server Iconsets only by Admins */
    ensureWritePermission(
        iconset: { username: string | null },
        user: { email: string; access: AuthUserAccess },
        serverMessage = 'Only System Admin can edit Server Resource',
    ): void {
        if (iconset.username && iconset.username !== user.email && user.access === AuthUserAccess.USER) {
            throw new Err(400, null, 'You don\'t have permission to access this resource');
        } else if (!iconset.username && user.access !== AuthUserAccess.ADMIN) {
            throw new Err(400, null, serverMessage);
        }
    }

    /** Find an Icon in an Iconset by its numeric id or its URL encoded path or name */
    async icon(iconset: string, icon: number | string) {
        if (!isNaN(Number(icon))) {
            return await this.config.models.Icon.fromIconset(iconset, icon);
        }

        const decoded = decodeURIComponent(String(icon)).replace(/^\/+/, '');
        const { name, dir, ext } = path.posix.parse(decoded);
        const iconName = dir ? `${dir}/${name}` : name;

        return await this.config.models.Icon.fromPath(iconset, {
            path: `${iconset}/${decoded}`,
            pathNoExt: `${iconset}/${iconName}`,
            name: iconName,
            format: ext.toLowerCase(),
        });
    }

    /** Delete an internal Iconset once the user's last File using it is gone */
    async deleteUnused(uid: string, email: string): Promise<void> {
        const iconset = await this.config.models.Iconset.from(uid);

        const shared = await this.config.models.ProfileFile.countByIconset(uid) > 0;

        if (!shared && iconset.username_internal && iconset.username && iconset.username === email) {
            await this.delete(uid);
        }
    }

    /** Delete an Iconset and its Icons, clearing every reference to it */
    async delete(uid: string): Promise<void> {
        await this.config.models.Icon.deleteByIconset(uid);
        await this.config.models.Iconset.detach([uid]);
        await new ProfileOverlayControl(this.config).detachIconsets([uid]);
        await this.config.models.Iconset.delete(uid);
    }
}
