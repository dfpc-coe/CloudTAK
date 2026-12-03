import Modeler from '@openaddresses/batch-generic';
import type { GenericListInput } from '@openaddresses/batch-generic';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, eq, inArray } from 'drizzle-orm';
import { ProfileSession } from '../schema.js';

export default class ProfileSessionModel extends Modeler<typeof ProfileSession> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, ProfileSession);
    }

    async listFor(username: string, query: Omit<GenericListInput, 'where'> = {}) {
        return await this.list({
            ...query,
            where: eq(this.generic.username, username),
        });
    }

    async idsFor(username: string): Promise<string[]> {
        const sessions = await this.pool.select({ id: this.generic.id })
            .from(this.generic)
            .where(eq(this.generic.username, username));

        return sessions.map(session => session.id);
    }

    async deleteMany(ids: string[]): Promise<void> {
        await this.pool.delete(this.generic).where(inArray(this.generic.id, ids));
    }

    async byRefresh(hash: string) {
        const [session] = await this.pool.select({
            id: this.generic.id,
            username: this.generic.username,
            expired: sql<boolean>`${this.generic.refresh_expires} IS NULL OR ${this.generic.refresh_expires} < Now()`,
        })
            .from(this.generic)
            .where(eq(this.generic.refresh_hash, hash))
            .limit(1);

        return session;
    }

    /**
     * Find the session that most recently rotated away from a refresh token
     *
     * @param hash - Hash of the superseded refresh token
     * @param graceSecs - Seconds after a rotation during which the session is reported as recent
     */
    async byPreviousRefresh(hash: string, graceSecs: number) {
        const [session] = await this.pool.select({
            id: this.generic.id,
            recent: sql<boolean>`${this.generic.last_refreshed} > Now() - make_interval(secs => ${graceSecs})`,
        })
            .from(this.generic)
            .where(eq(this.generic.refresh_previous_hash, hash))
            .limit(1);

        return session;
    }
}
