import test from 'node:test';
import assert from 'node:assert';
import { canReadScoped } from '../lib/access.js';
import type { Requester } from '../lib/access.js';

const requesters: Record<string, Requester> = {
    admin: { email: 'admin@example.com', is_admin: () => true },
    agency: { email: 'agency@example.com', is_admin: () => false },
    user: { email: 'user@example.com', is_admin: () => false },
};

const resources: Record<string, (requester: Requester) => { username: string | null }> = {
    own: requester => ({ username: requester.email }),
    other: () => ({ username: 'other@example.com' }),
    server: () => ({ username: null }),
};

test('Access: canReadScoped', () => {
    const expected: Record<string, Record<string, boolean>> = {
        admin: { own: true, other: true, server: true },
        agency: { own: true, other: false, server: true },
        user: { own: true, other: false, server: true },
    };

    for (const requester of Object.keys(requesters)) {
        for (const resource of Object.keys(resources)) {
            assert.equal(
                canReadScoped(requesters[requester], resources[resource](requesters[requester])),
                expected[requester][resource],
                `${requester} on ${resource} resource`,
            );
        }
    }
});

test('Access: canReadScoped agrees with the CloudTAK API', async () => {
    // Loaded by path so the API source stays out of this package's build
    const api: { canReadScoped: typeof canReadScoped } = await import(new URL('../../../api/common/access.ts', import.meta.url).href);

    for (const requester of Object.keys(requesters)) {
        for (const resource of Object.keys(resources)) {
            const target = resources[resource](requesters[requester]);

            assert.equal(
                canReadScoped(requesters[requester], target),
                api.canReadScoped(requesters[requester], target),
                `${requester} on ${resource} resource`,
            );
        }
    }
});
