import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { PropType } from 'vue';

const tabler = vi.hoisted(() => {
    const blank = (name: string) => ({ name, render: () => null });
    return {
        TablerAlert: {
            name: 'TablerAlert',
            props: ['err'],
            template: '<div class="alert">{{ err.message }}</div>',
        },
        TablerBadge: blank('TablerBadge'),
        TablerNone: blank('TablerNone'),
        TablerInput: blank('TablerInput'),
        TablerDropdown: blank('TablerDropdown'),
        TablerDelete: blank('TablerDelete'),
        TablerIconButton: {
            name: 'TablerIconButton',
            emits: ['click'],
            template: '<button class="edit" @click="$emit(\'click\', $event)"><slot /></button>',
        },
    };
});
vi.mock('@tak-ps/vue-tabler', () => tabler);

vi.mock('vue-router', async (importOriginal) => ({
    ...await importOriginal<typeof import('vue-router')>(),
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../../stores/device.ts', () => ({
    useDeviceStore: () => ({ network: { isOnline: true } }),
}));

import MissionUsers from './MissionUsers.vue';
import type { MissionRoleType } from '../../types.ts';

// Render the slots the component fills, the real ones pull in the whole app
/* eslint-disable vue/one-component-per-file */
const Contact = defineComponent({
    props: { contact: { type: Object as PropType<{ notes: string }>, required: true } },
    setup(props, { slots }) {
        return () => h('div', { class: 'contact' }, [
            h('span', { class: 'notes' }, props.contact.notes),
            slots.actions?.(),
            slots.expanded?.(),
        ]);
    },
});

const Pass = defineComponent({
    setup(_props, { slots }) {
        return () => h('div', [slots.buttons?.(), slots.default?.()]);
    },
});

type Options = {
    defaultRole?: MissionRoleType;
    passwordProtected?: boolean;
    own?: MissionRoleType;
};

function subscription(opts: Options = {}) {
    return {
        meta: {
            guid: 'guid',
            passwordProtected: opts.passwordProtected ?? false,
            defaultRole: opts.defaultRole ? { type: opts.defaultRole } : undefined,
            groups: [],
        },
        role: { type: opts.own ?? 'MISSION_OWNER', permissions: [] },
        subscriptions: vi.fn(async () => [
            { clientUid: 'client', username: 'someone', role: { type: 'MISSION_SUBSCRIBER', permissions: [] } },
        ]),
        invites: vi.fn(async () => []),
        changeRole: vi.fn(),
        removeUser: vi.fn(),
    };
}

async function open(sub: ReturnType<typeof subscription>) {
    const wrapper = mount(MissionUsers, {
        props: { subscription: sub as never },
        global: {
            stubs: {
                MenuTemplate: Pass,
                Contact,
                StandardItem: true,
                UserClientSelect: true,
                Offline: true,
            },
        },
    });
    await flushPromises();
    await wrapper.find('button.edit').trigger('click');
    return wrapper;
}

function options(wrapper: Awaited<ReturnType<typeof open>>): Record<string, { disabled: boolean, title: string }> {
    const found: Record<string, { disabled: boolean, title: string }> = {};
    for (const option of wrapper.findAll('option')) {
        found[option.text()] = {
            disabled: (option.element as HTMLOptionElement).disabled,
            title: option.attributes('title') || '',
        };
    }
    return found;
}

describe('MissionUsers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('shows the role name instead of the TAK Server constant', async () => {
        const wrapper = await open(subscription());
        expect(wrapper.find('.notes').text()).toBe('Subscriber');
    });

    it('offers every role while the default role is Read Only', async () => {
        const wrapper = await open(subscription({ defaultRole: 'MISSION_READONLY_SUBSCRIBER' }));
        expect(Object.values(options(wrapper)).some((option) => option.disabled)).toBe(false);
        expect(wrapper.text()).not.toContain('default role');
    });

    it('greys out roles below the default role and says why', async () => {
        const wrapper = await open(subscription({ defaultRole: 'MISSION_SUBSCRIBER' }));
        const found = options(wrapper);
        expect(found['Read Only'].disabled).toBe(true);
        expect(found['Read Only'].title).toContain('only allowed on password protected Data Syncs');
        expect(found['Subscriber'].disabled).toBe(false);
        expect(found['Owner'].disabled).toBe(false);
        expect(wrapper.text()).toContain('Roles below Subscriber (the default role)');
    });

    it('allows roles below the default role on a password protected Data Sync', async () => {
        const wrapper = await open(subscription({ defaultRole: 'MISSION_SUBSCRIBER', passwordProtected: true }));
        expect(options(wrapper)['Read Only'].disabled).toBe(false);
    });

    it('does not offer roles above the role of the user', async () => {
        const sub = subscription({ own: 'MISSION_SUBSCRIBER' });
        sub.role.permissions = ['MISSION_SET_ROLE'] as never;
        const wrapper = await open(sub);
        expect(options(wrapper)['Owner'].disabled).toBe(true);
    });

    it('shows the reason a role change failed and restores the selection', async () => {
        const sub = subscription({ defaultRole: 'MISSION_READONLY_SUBSCRIBER' });
        sub.changeRole.mockRejectedValue(new Error('validateRoleAssignment failed!'));
        const wrapper = await open(sub);
        const select = wrapper.find('select');
        await select.setValue('MISSION_OWNER');
        await flushPromises();
        expect(sub.changeRole).toHaveBeenCalledWith(expect.objectContaining({ clientUid: 'client' }), 'MISSION_OWNER');
        expect(wrapper.find('.alert').text()).toBe('validateRoleAssignment failed!');
        expect((select.element as HTMLSelectElement).value).toBe('MISSION_SUBSCRIBER');
    });
});
