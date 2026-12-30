import { db } from '../database.ts';
import type { ContactRecord } from '../types.ts';
import { server } from '../std.ts';
import BaseInterface, { coalesce } from './interface.ts';
import type {
    BaseInterface_ListOptions,
    BaseInterface_FromOptions,
    BaseInterface_SyncOptions
} from './interface.ts';

export type Contact_ListOptions = BaseInterface_ListOptions & {
    filter?: string;
};

export type Contact_FromOptions = BaseInterface_FromOptions;

export default class ContactManager extends BaseInterface {
    static readonly listCacheKey = 'contact';

    static async count(): Promise<number> {
        return await db.contact.count();
    }

    static async list(opts: Contact_ListOptions = {}): Promise<ContactRecord[]> {
        await this.hydrate(opts);

        let collection = db.contact.toCollection();

        if (opts.filter) {
            const filter = opts.filter.toLowerCase();
            collection = collection.filter((c) => {
                return c.callsign.toLowerCase().includes(filter);
            });
        }

        return await collection.toArray();
    }

    static async from(
        uid: string,
        opts?: Contact_FromOptions
    ): Promise<ContactRecord | undefined> {
        if (opts?.sync) {
            await this.sync();
        }

        return await db.contact.get(uid);
    }

    static async getByCallsign(callsign: string): Promise<ContactRecord | undefined> {
        return await db.contact.where('callsign').equals(callsign).first();
    }

    static async put(contact: ContactRecord): Promise<void> {
        await db.contact.put(contact);
    }

    /**
     * Keep the contact's role letters in step with its latest position. The TAK
     * Server contact list carries no custom role, so CoT is the only source
     */
    static async setRoleLabel(contact: ContactRecord, roleLabel: string): Promise<void> {
        if ((contact.roleLabel ?? '') === roleLabel) return;
        await db.contact.update(contact.uid, { roleLabel });
    }

    static async sync(opts: BaseInterface_SyncOptions = {}): Promise<void> {
        await coalesce(this.listCacheKey, opts, async () => {
            const res = await server.GET('/api/marti/api/contacts/all');

            if (res.error) throw new Error(res.error.message);

            // The rows are replaced, so carry the local-only role letters over
            await db.transaction('rw', db.contact, db.cache, async () => {
                const labels = new Map(
                    (await db.contact.toArray()).map((c: ContactRecord) => [c.uid, c.roleLabel])
                );

                await db.contact.clear();
                await db.contact.bulkPut(res.data.map((c) => ({ ...c, roleLabel: labels.get(c.uid) })));
                await db.cache.put({
                    key: this.listCacheKey,
                    updated: Date.now()
                });
            });
        });
    }
}
