import path from 'node:path';
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import Config from '../../../common/config.js';
import S3 from '../../../common/aws/s3.js';
import type { Profile } from '../../../common/schema.js';
import { ProfileConfigDefaults, ORGANISATION_DEFAULT_KEYS } from './profile.js';
import { profileUid } from '../../../common/control/takserver.js';
import VideoServiceControl from './video-service.js';
import ProfileOverlayControl from '../../../common/control/profile-overlay.js';
import { revokeSessions, revokeWebSockets } from '../user/session.js';
import { canonicalUsername } from '../../../common/models/Profile.js';
import Err from '@openaddresses/batch-error';
import type { AuthUser } from '../../../common/auth.js';
import { isOwnerOrAdmin } from '../../../common/access.js';

export default class UserControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    /**
     * Provision a new CloudTAK User - creating the underlying Profile,
     * per-user config defaults, and the default Basemap overlay
     */
    async generate(
        input: InferInsertModel<typeof Profile>,
    ): Promise<InferSelectModel<typeof Profile>> {
        const profile = await this.config.models.Profile.generate({
            ...input,
            username: canonicalUsername(input.username),
        });

        // Create a new ProfileConfig for each default setting.
        // For display settings (present in FullConfig) check for admin-configured system defaults;
        // for all other settings (tak::*, menu::*) use the ProfileConfigDefaults directly.
        const displayDefaults = {
            'display::stale': ProfileConfigDefaults['display::stale'],
            'display::distance': ProfileConfigDefaults['display::distance'],
            'display::elevation': ProfileConfigDefaults['display::elevation'],
            'display::area': ProfileConfigDefaults['display::area'],
            'display::speed': ProfileConfigDefaults['display::speed'],
            'display::projection': ProfileConfigDefaults['display::projection'],
            'display::zoom': ProfileConfigDefaults['display::zoom'],
            'display::style': ProfileConfigDefaults['display::style'],
            'display::coordinate': ProfileConfigDefaults['display::coordinate'],
            'display::text': ProfileConfigDefaults['display::text'],
            'display::icon_rotation': ProfileConfigDefaults['display::icon_rotation'],
            'display::radiation_dose': ProfileConfigDefaults['display::radiation_dose'],
        };

        const systemDisplayDefaults = await this.config.models.Setting.typedMany(displayDefaults);

        const configs: Array<Promise<unknown>> = [];

        for (const [key, value] of Object.entries(systemDisplayDefaults)) {
            configs.push(this.config.models.ProfileConfig.commit(profile.username, { [key]: value }));
        }

        for (const key of Object.keys(ProfileConfigDefaults) as (keyof typeof ProfileConfigDefaults)[]) {
            if (key in displayDefaults) continue;
            // These follow the organisation default until the user chooses (see ProfileControl.from)
            if ((ORGANISATION_DEFAULT_KEYS as readonly string[]).includes(key)) continue;
            configs.push(this.config.models.ProfileConfig.commit(profile.username, {
                [key]: ProfileConfigDefaults[key],
            }));
        }

        await Promise.all(configs);

        const overlayControl = new ProfileOverlayControl(this.config);
        await overlayControl.ensureDefaultBasemap(profile.username);
        await overlayControl.ensureDefaultTerrain(profile.username);

        return profile;
    }

    /**
     * Disable or re-enable a user - a disabled user retains their Profile and data
     * but can no longer authenticate, all of their login sessions are removed and
     * every WebSocket they hold is closed, however it was authenticated
     */
    async disable(username: string, disabled: boolean): Promise<InferSelectModel<typeof Profile>> {
        const profile = await this.config.models.Profile.commit(username, {
            disabled,
            updated: new Date().toISOString(),
        });

        if (disabled) await this.revokeAccess(profile.username);

        return profile;
    }

    /** Login sessions are open to the user they belong to and System Admins */
    ensureSessionAccess(user: AuthUser, username: string, action: string): void {
        if (!isOwnerOrAdmin(user, { username })) {
            throw new Err(403, null, `Only a System Administrator can ${action} login sessions for another user`);
        }
    }

    /** Remove the login sessions of a user and close every WebSocket they hold */
    async revokeAccess(username: string): Promise<void> {
        await revokeSessions(this.config, await this.config.models.ProfileSession.idsFor(username));
        await revokeWebSockets(this.config, { usernames: [username] });
    }

    /**
     * Irreversibly erase a user and their personal data
     *
     * Everything the user owns is deleted - settings, credentials, files, chats, features,
     * overlays, video leases, imports, basemaps, iconsets and the CoreForms, CoreFormResponses,
     * CoreEntities & CoreDevices they authored - followed by the Profile itself. Connections,
     * Layers & Data Syncs are operational resources that are retained with their author cleared.
     *
     * Stored objects are removed before the database so that a failure part way through can
     * be resolved by erasing the user again.
     */
    async erase(username: string): Promise<void> {
        await this.disable(username, true);
        const overlayControl = new ProfileOverlayControl(this.config);

        const leases = await this.config.models.VideoLease.list({
            limit: Number.MAX_SAFE_INTEGER,
            where: sql`username = ${username}`,
        });

        if (leases.items.length) {
            const videoControl = new VideoServiceControl(this.config);

            if ((await videoControl.settings()).configured) {
                for (const lease of leases.items) {
                    await videoControl.delete(lease.id, { username, admin: true });
                }
            }
        }

        const imports = await this.config.models.Import.list({
            limit: Number.MAX_SAFE_INTEGER,
            where: sql`username = ${username}`,
        });

        for (const imported of imports.items) {
            await S3.del(`import/${imported.id}${path.parse(imported.name).ext}`);
        }

        // Listing returns a single page of objects so the prefix is deleted until it is empty
        while ((await S3.list(`profile/${username}/`)).length) {
            await S3.del(`profile/${username}/`, { recurse: true });
        }

        await this.config.pg.transaction(async (tx) => {
            const iconsets = await this.config.models.Iconset.uidsFor(username, tx);

            await this.config.models.Profile.eraseVideo(username, tx);

            await overlayControl.eraseUser(username, tx);
            await this.config.models.Profile.eraseFiles(username, tx);

            if (iconsets.length) {
                await overlayControl.detachIconsets(iconsets, tx);
                await this.config.models.Iconset.detach(iconsets, tx);
                await this.config.models.Iconset.eraseUser(username, iconsets, tx);
            }

            await this.config.models.Profile.erase(username, profileUid(username), tx);
        });
    }
}
