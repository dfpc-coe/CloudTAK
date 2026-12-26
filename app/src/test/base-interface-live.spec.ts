import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import type { Observable } from 'dexie';

import { db } from '../database.ts';
import KV from '../base/kv.ts';
import ProfileFileManager from '../base/profile-file.ts';

function first<T>(observable: Observable<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const sub = observable.subscribe({
            next: (value) => {
                resolve(value);
                queueMicrotask(() => sub.unsubscribe());
            },
            error: reject
        });
    });
}

beforeEach(async () => {
    await Promise.all([db.kv.clear(), db.profile_file.clear()]);
    await db.kv.bulkPut([{ key: 'b', value: '2' }, { key: 'a', value: '1' }]);
});

describe('BaseInterface live defaults', () => {
    it('liveCount follows count()', async () => {
        expect(await first(KV.liveCount())).toBe(2);
    });

    it('liveList follows list() and passes options through', async () => {
        expect((await first(KV.liveList())).map((kv) => kv.key)).toEqual(['a', 'b']);

        await db.profile_file.bulkPut([
            { id: '1', name: 'Alpha' },
            { id: '2', name: 'Bravo' }
        ] as never[]);

        const files = await first(ProfileFileManager.liveList({ filter: 'brav' }));
        expect(files.map((file) => file.name)).toEqual(['Bravo']);
    });

    it('liveFrom follows from() and emits again on change', async () => {
        const seen: (string | undefined)[] = [];

        await new Promise<void>((resolve, reject) => {
            const sub = KV.liveFrom('a').subscribe({
                next: (kv) => {
                    seen.push(kv?.value);
                    if (seen.length === 1) void KV.update('a', '9');
                    if (seen.length === 2) {
                        sub.unsubscribe();
                        resolve();
                    }
                },
                error: reject
            });
        });

        expect(seen).toEqual(['1', '9']);
    });
});
