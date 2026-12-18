import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../database.ts', () => ({ db: {}, liveQuery: vi.fn() }));
vi.mock('../../std.ts', () => ({ server: {} }));

import GroupManager from '../../base/group.ts';
import GroupSelect from './GroupSelect.vue';
import type { GroupChannel } from '../../types.ts';

function channel(name: string, direction: Array<string>, active = true): GroupChannel {
    return {
        name,
        direction,
        active,
        created: '2026-01-01T00:00:00Z',
        type: 'LDAP',
        bitpos: 1,
    } as unknown as GroupChannel;
}

async function names(props: Record<string, unknown>): Promise<Array<string>> {
    const wrapper = mount(GroupSelect, {
        props: { modelValue: [], ...props },
        global: {
            stubs: {
                TablerInput: true,
                TablerLoading: true,
                TablerNone: true,
            },
        },
    });
    await flushPromises();
    return wrapper.findAll('.user-select-none').map((el) => el.text());
}

describe('GroupSelect', () => {
    beforeEach(() => {
        vi.spyOn(GroupManager, 'list').mockResolvedValue([
            channel('Both', ['IN', 'OUT']),
            channel('Read Only', ['OUT']),
            channel('Send Only', ['IN']),
            channel('Inactive Writer', ['IN'], false),
        ]);
    });

    it('lists every Channel without a direction', async () => {
        expect(await names({})).toEqual(['Both', 'Inactive Writer', 'Read Only', 'Send Only']);
    });

    it('only lists Channels the user can write to for direction IN', async () => {
        expect(await names({ direction: 'IN' })).toEqual(['Both', 'Inactive Writer', 'Send Only']);
    });

    it('combines with the active filter', async () => {
        expect(await names({ direction: 'IN', active: true })).toEqual(['Both', 'Send Only']);
    });
});
