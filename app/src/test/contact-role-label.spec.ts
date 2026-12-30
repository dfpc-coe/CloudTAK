import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContactRecord } from '../types.ts';

const GET = vi.hoisted(() => vi.fn());
vi.mock('../std.ts', () => ({ server: { GET }, bearer: () => undefined, stdurl: (url: string) => url }));

import { db } from '../database.ts';
import ContactManager from '../base/contact.ts';

const contact: ContactRecord = {
    uid: 'a',
    callsign: 'A',
    notes: '',
    filterGroups: null,
    team: 'Cyan',
    role: 'HQ',
    takv: ''
};

beforeEach(async () => {
    await db.contact.clear();
    await db.cache.clear();
    GET.mockReset();
});

describe('ContactManager role letters', () => {
    it('follows a change of role, including back to a plain dot', async () => {
        await db.contact.put(contact);

        await ContactManager.setRoleLabel(contact, 'SO');
        expect((await db.contact.get('a'))?.roleLabel).toBe('SO');

        await ContactManager.setRoleLabel((await db.contact.get('a'))!, '');
        expect((await db.contact.get('a'))?.roleLabel).toBe('');
    });

    it('keeps the letters when the list is refreshed from the server', async () => {
        await db.contact.put({ ...contact, roleLabel: 'SO' });
        GET.mockResolvedValue({ data: [{ ...contact, callsign: 'RENAMED' }] });

        await ContactManager.sync();

        const row = await db.contact.get('a');
        expect(row?.callsign).toBe('RENAMED');
        expect(row?.roleLabel).toBe('SO');
    });
});
