import test from 'node:test';
import assert from 'node:assert';
import { AuthUser, AuthUserAccess, ResourceCreationScope } from '../common/auth.js';
import {
    isOwner,
    isOwnerOrAdmin,
    canReadScoped,
    canWriteScoped,
    canScope,
    scopeOwner,
} from '../common/access.js';

const admin = new AuthUser(AuthUserAccess.ADMIN, 'admin@example.com', 'token');
const agency = new AuthUser(AuthUserAccess.AGENCY, 'agency@example.com', 'token');
const user = new AuthUser(AuthUserAccess.USER, 'user@example.com', 'token');

const requesters = { admin, agency, user };

const resources = {
    own: (requester: AuthUser) => ({ username: requester.email }),
    other: () => ({ username: 'other@example.com' }),
    server: () => ({ username: null }),
};

type Requesters = keyof typeof requesters;
type Resources = keyof typeof resources;

function matrix(
    name: string,
    fn: (requester: AuthUser, resource: { username: string | null }) => boolean,
    expected: Record<Requesters, Record<Resources, boolean>>,
) {
    test(`Access: ${name}`, () => {
        for (const requester of Object.keys(requesters) as Requesters[]) {
            for (const resource of Object.keys(resources) as Resources[]) {
                assert.equal(
                    fn(requesters[requester], resources[resource](requesters[requester])),
                    expected[requester][resource],
                    `${requester} on ${resource} resource`,
                );
            }
        }
    });
}

matrix('isOwner', isOwner, {
    admin: { own: true, other: false, server: false },
    agency: { own: true, other: false, server: false },
    user: { own: true, other: false, server: false },
});

matrix('isOwnerOrAdmin', isOwnerOrAdmin, {
    admin: { own: true, other: true, server: true },
    agency: { own: true, other: false, server: false },
    user: { own: true, other: false, server: false },
});

matrix('canReadScoped', canReadScoped, {
    admin: { own: true, other: true, server: true },
    agency: { own: true, other: false, server: true },
    user: { own: true, other: false, server: true },
});

matrix('canWriteScoped', canWriteScoped, {
    admin: { own: true, other: true, server: true },
    agency: { own: true, other: false, server: false },
    user: { own: true, other: false, server: false },
});

test('Access: canScope', () => {
    assert.equal(canScope(admin, ResourceCreationScope.SERVER), true);
    assert.equal(canScope(admin, ResourceCreationScope.USER), true);
    assert.equal(canScope(admin, undefined), true);

    for (const requester of [agency, user]) {
        assert.equal(canScope(requester, ResourceCreationScope.SERVER), false);
        assert.equal(canScope(requester, ResourceCreationScope.USER), true);
        assert.equal(canScope(requester, undefined), true);
    }
});

test('Access: scopeOwner', () => {
    assert.equal(scopeOwner(admin, ResourceCreationScope.SERVER), null);
    assert.equal(scopeOwner(admin, undefined), null);
    assert.equal(scopeOwner(admin, ResourceCreationScope.USER), 'admin@example.com');

    for (const requester of [agency, user]) {
        assert.equal(scopeOwner(requester, ResourceCreationScope.SERVER), requester.email);
        assert.equal(scopeOwner(requester, ResourceCreationScope.USER), requester.email);
        assert.equal(scopeOwner(requester, undefined), requester.email);
    }
});
