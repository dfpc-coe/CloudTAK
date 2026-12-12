import type { TakGroup } from '../../common/models/ScimGroup.js';
import type ConfigStateful from '../config.js';
import TAKServerControl from '../../common/control/takserver.js';

/**
 * Periodically sync the TAK Server Group list into the scim_group table
 * via the Admin Certificate
 *
 * While an Identity Provider provisions TAK Server Groups over SCIM the Groups
 * are its to create and remove, and the sync only sets what the TAK Server
 * reports for them. Otherwise the table mirrors the TAK Server Groups
 * @class
 */
export default class Groups {
    config: ConfigStateful;

    /**
     * Guard against overlapping sync runs if a run takes
     * longer than the interval
     */
    syncing: boolean;

    /**
     * A sync requested while one is running, which may have read settings
     * that have since changed - run again once it finishes
     */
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

        // Re-checked for TypeScript's benefit - configured() cannot narrow class properties
        const { cert, key } = this.config.server.auth;
        if (!cert || !key) return;

        this.syncing = true;

        try {
            const api = await new TAKServerControl(this.config).withAuth({ cert, key });

            // The same Group is returned once per direction (IN/OUT) - dedupe on bitpos
            const groups = new Map<number, TakGroup>();
            for (const group of (await api.Group.list({ useCache: true })).data) {
                groups.set(group.bitpos, {
                    bitpos: group.bitpos,
                    name: group.name,
                    type: group.type,
                    description: group.description || '',
                });
            }

            // The Admin cert is always a member of at least one Group - treat an
            // empty response as an anomaly rather than truncating the table
            if (!groups.size) return;

            const settings = await this.config.models.Setting.typedMany({
                'scim::enabled': false,
                'scim::group::enabled': false,
                'scim::group::prefix': '',
            });

            if (settings['scim::enabled'] && settings['scim::group::enabled']) {
                await this.config.models.ScimGroup.augment([...groups.values()]);
            } else {
                await this.config.models.ScimGroup.replace(settings['scim::group::prefix'], [...groups.values()]);
            }
        } finally {
            this.syncing = false;
        }

        if (this.pending) {
            this.pending = false;
            await this.sync();
        }
    }
}
