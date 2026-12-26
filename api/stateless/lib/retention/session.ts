import { sql } from 'drizzle-orm';
import type ConfigStateless from '../../config.js';
import { ProfileSession } from '../../../common/schema.js';
import type { RetentionTask, RetentionTaskResult } from '../retention.js';

// A login session is only listed (Settings > Sessions) and never removed once it can no longer be
// used, so the list grows with every login. Expired sessions are kept this long first, so a session
// that has just run out is still visible
export const SESSION_GRACE_DAYS = 7;

const task: RetentionTask = {
    name: 'session',
    run: async (config: ConfigStateless): Promise<RetentionTaskResult> => {
        const start = Date.now();

        const settings = await config.models.Setting.typedMany({
            'login::token::expiry': 192,
            'login::refresh::expiry': 720,
        });

        // A session with no refresh expiry predates refresh tokens and lives as long as its access
        // token does, so it is treated as expiring then (or after a refresh lifetime if that is longer)
        const hours = Math.max(settings['login::token::expiry'], settings['login::refresh::expiry']);
        const cutoff = new Date(Date.now() - SESSION_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString();

        const deleted = await config.models.ProfileSession.pool.delete(ProfileSession)
            .where(sql`
                COALESCE(
                    ${ProfileSession.refresh_expires},
                    ${ProfileSession.created} + make_interval(hours => ${hours})
                ) < ${cutoff}::timestamptz
            `)
            .returning({ deleted: sql<number>`1` });

        return {
            name: task.name,
            status: 'success',
            deleted: deleted.length,
            duration: Date.now() - start,
            message: deleted.length ? undefined : 'No expired login sessions found',
        };
    },
};

export default task;
