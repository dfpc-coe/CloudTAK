import type { TakGroup } from '../../common/models/ScimGroup.js';
import type ConfigStateful from '../config.js';
import TAKServerControl from '../../common/control/takserver.js';

/**
 * Periodically sync the TAK Server Group list into the scim_group table
 * via the Admin Certificate
 *
 * While an Identity Provider provisions TAK Server Groups over SCIM the Groups
 * are its to create and remove, and the sync only sets what the TAK Server
 * reports for them by name. Otherwise the table mirrors the TAK Server Groups
 * @class
 */
export default class Groups {
    config: ConfigStateful;

    /**
     * Guard against overlapping sync runs if a run takes
     * longer than the interval
     */
    syncing: boolean;

    /** A sync requested while one is running - run again once it finishes */
    pending: boolean;

    syncInterval?: ReturnType<typeof setInterval>;

    constructor(config: ConfigStateful) {
        this.config = config;
        this.syncing = false;
        this.pending = false;
    }

    async init(): Promise<void> {
        this.syncInterval = setInterval(() => {
            this.sync().catch((err) => {
                console.error('not ok - failed to sync TAK Server Groups:', err);
            });
        }, 5 * 60 * 1000);

        this.syncInterval.unref();

        try {
            await this.sync();
        } catch (err) {
            console.error('not ok - failed to sync TAK Server Groups:', err);
        }
    }

    close(): void {
        if (this.syncInterval) {
            clearInterval(this.syncInterval);
            this.syncInterval = undefined;
        }
    }

    /**
     * The Groups API can only be queried once an Admin Certificate has been
     * configured - until then sync runs are skipped, resuming automatically
     * on the next interval once the server is configured
     */
    configured(): boolean {
        return !!(
            this.config.server.api
            && this.config.server.auth.cert
            && this.config.server.auth.key
        );
    }

    async sync(): Promise<void> {
        if (!this.configured()) return;

        if (this.syncing) {
            this.pending = true;
            return;
        }

        this.syncing = true;

        try {
            await this.#sync();
        } finally {
            this.syncing = false;

            if (this.pending) {
                this.pending = false;

                this.sync().catch((err) => {
                    console.error('not ok - failed to sync TAK Server Groups:', err);
                });
            }
        }
    }

    async #sync(): Promise<void> {
        const { cert, key } = this.config.server.auth;
        if (!cert || !key) return;

        const settings = await this.config.models.Setting.typedMany({
            'scim::enabled': false,
            'scim::group::enabled': false,
            'scim::group::prefix': '',
        });

        const provisioned = settings['scim::enabled'] && settings['scim::group::enabled'];

        await this.config.models.ScimGroup.reset(provisioned, settings['scim::group::prefix']);

        const api = await new TAKServerControl(this.config).withAuth({ cert, key });

        // The name identifies a TAK Server Group, which is returned once per direction (IN/OUT)
        const groups = new Map<string, TakGroup>();
        for (const group of (await api.Group.list({ useCache: true })).data) {
            groups.set(group.name, {
                bitpos: group.bitpos,
                name: group.name,
                type: group.type,
                description: group.description || '',
            });
        }

        // The Admin cert is always a member of at least one Group - treat an
        // empty response as an anomaly rather than truncating the table
        if (!groups.size) return;

        if (provisioned) {
            await this.config.models.ScimGroup.augment([...groups.values()]);
        } else {
            await this.config.models.ScimGroup.replace(settings['scim::group::prefix'], [...groups.values()]);
        }
    }
}
