import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

vi.mock('vue-router', () => ({
    useRouter: () => ({ push: vi.fn() })
}));

vi.mock('../../base/subscription.ts', () => ({ default: class {} }));

vi.mock('../../components/CloudTAK/util/MenuTemplate.vue', () => ({
    default: { template: '<div><slot /></div>' }
}));

vi.mock('../../components/CloudTAK/util/UserClientSelect.vue', () => ({
    default: { template: '<div />' }
}));

vi.mock('../../components/util/Offline.vue', () => ({
    default: { template: '<div />' }
}));

vi.mock('../../base/contact.ts', () => ({
    default: {
        from: async (uid: string) => {
            if (uid === 'ANDROID-abcdef123456') return { uid, callsign: 'Alpha 1', team: 'Blue', takv: 'ATAK-CIV 5.5' };
            return undefined;
        }
    }
}));

vi.mock('../../base/profile.ts', () => ({
    default: {
        get: async () => undefined
    }
}));

vi.mock('../../stores/device.ts', () => ({
    useDeviceStore: () => ({ network: { isOnline: true } })
}));

vi.mock('../../stores/map.ts', () => ({
    useMapStore: () => ({ worker: { db: { get: async () => undefined } } })
}));

import { TablerDelete } from '@tak-ps/vue-tabler';
import MissionUsers from './MissionUsers.vue';

const stubs = {
    ContactPuck: true
};

function sub(clientUid: string, username: string, type: string) {
    return {
        clientUid,
        username,
        createTime: '2026-01-01T00:00:00.000Z',
        role: { type, permissions: [] }
    };
}

async function render(subscriptions: ReturnType<typeof sub>[], role = 'MISSION_OWNER') {
    const changeRole = vi.fn(async () => undefined);

    const wrapper = mount(MissionUsers, {
        props: {
            subscription: {
                role: { type: role, permissions: [] },
                meta: { groups: [] },
                subscriptions: async () => subscriptions,
                invites: async () => [],
                changeRole
            } as never
        },
        global: { stubs }
    });

    await flushPromises();

    return { wrapper, changeRole };
}

describe('MissionUsers', () => {
    it('shows one collapsed row per username', async () => {
        const { wrapper } = await render([
            sub('ANDROID-CloudTAK-alice@example.com', 'alice@example.com', 'MISSION_OWNER'),
            sub('ANDROID-abcdef123456', 'alice@example.com', 'MISSION_OWNER'),
            sub('ANDROID-999999zzzzzz', 'bob@example.com', 'MISSION_SUBSCRIBER'),
            sub('ANDROID-anon', '', 'MISSION_SUBSCRIBER')
        ]);

        const rows = wrapper.findAll('.mission-user');
        expect(rows).toHaveLength(3);
        expect(rows[0].text()).not.toContain('Alpha 1');
        expect(rows[0].text()).toContain('alice@example.com');
        expect(rows[0].text()).toContain('2 clients');
        expect(rows[0].text()).toContain('Owner');
        expect(wrapper.find('select').exists()).toBe(false);
        expect(wrapper.findComponent(TablerDelete).exists()).toBe(false);
    });

    it('expands to the role control and one row per client', async () => {
        const { wrapper, changeRole } = await render([
            sub('ANDROID-CloudTAK-alice@example.com', 'alice@example.com', 'MISSION_OWNER'),
            sub('ANDROID-abcdef123456', 'alice@example.com', 'MISSION_OWNER'),
            sub('ANDROID-999999zzzzzz', 'bob@example.com', 'MISSION_SUBSCRIBER')
        ]);

        const rows = wrapper.findAll('.mission-user');
        await rows[0].find('.mission-user-header').trigger('click');

        expect(rows[0].text()).toContain('CloudTAK');
        expect(rows[0].text()).toContain('ATAK-CIV 5.5');
        expect(rows[0].text()).toContain('Alpha 1');
        expect(rows[0].text()).toContain('This is the only owner');

        const options = rows[0].findAll('option');
        expect(options.map((o) => o.attributes('disabled') !== undefined)).toEqual([false, true, true]);

        const deletes = rows[0].findAllComponents(TablerDelete);
        expect(deletes).toHaveLength(2);
        expect(deletes[0].props('disabled')).toBe(false);
        expect(deletes[1].props('disabled')).toBe(false);

        await rows[0].find('.mission-user-header').trigger('click');
        await rows[1].find('.mission-user-header').trigger('click');
        expect(wrapper.findAll('select')).toHaveLength(1);

        await rows[1].find('select').setValue('MISSION_OWNER');
        expect(changeRole).toHaveBeenCalledWith({
            clientUid: 'ANDROID-999999zzzzzz',
            username: 'bob@example.com'
        }, 'MISSION_OWNER');
    });

    it('disables removing the only owner client', async () => {
        const { wrapper } = await render([
            sub('ANDROID-CloudTAK-alice@example.com', 'alice@example.com', 'MISSION_OWNER'),
            sub('ANDROID-999999zzzzzz', 'bob@example.com', 'MISSION_SUBSCRIBER')
        ]);

        const rows = wrapper.findAll('.mission-user');
        await rows[0].find('.mission-user-header').trigger('click');
        expect(rows[0].findComponent(TablerDelete).props('disabled')).toBe(true);

        await rows[1].find('.mission-user-header').trigger('click');
        expect(rows[1].findComponent(TablerDelete).props('disabled')).toBe(false);
    });

    it('hides role and remove controls from a plain subscriber', async () => {
        const { wrapper } = await render([
            sub('ANDROID-CloudTAK-alice@example.com', 'alice@example.com', 'MISSION_OWNER')
        ], 'MISSION_SUBSCRIBER');

        await wrapper.find('.mission-user-header').trigger('click');
        expect(wrapper.text()).toContain('Joined');
        expect(wrapper.find('select').exists()).toBe(false);
        expect(wrapper.findComponent(TablerDelete).exists()).toBe(false);
    });
});
