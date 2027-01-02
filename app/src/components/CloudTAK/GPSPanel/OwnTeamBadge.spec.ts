import 'fake-indexeddb/auto';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OwnTeamBadge from './OwnTeamBadge.vue';
import { db } from '../../../database.ts';
import type { Profile } from '../../../types.ts';

const mounted: Array<{ unmount(): void }> = [];

async function profile(values: Record<string, string>) {
    await db.profile.bulkPut(Object.entries(values).map(([key, value]) => ({ key: key as keyof Profile, value })));
}

async function show(title: string | null) {
    const wrapper = mount(OwnTeamBadge);
    mounted.push(wrapper);

    await vi.waitFor(() => {
        expect(wrapper.find('[data-test="own-team"]').exists()).toBe(title !== null);
        if (title !== null) expect(wrapper.find('[data-test="own-team"]').attributes('title')).toBe(title);
    });

    return wrapper;
}

beforeEach(async () => db.profile.clear());
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

describe('OwnTeamBadge', () => {
    it('is a dot in the team colour which names the role and team', async () => {
        await profile({ tak_group: 'Red', tak_role: 'Team Lead' });

        const badge = (await show('Team Lead, Red team')).find('[data-test="own-team"]');
        expect((badge.element as HTMLElement).style.backgroundColor).toBe('rgb(255, 0, 0)');
    });

    it('has a black border on a light team colour', async () => {
        await profile({ tak_group: 'White' });

        const badge = (await show('Team Member, White team')).find('[data-test="own-team"]');
        expect((badge.element as HTMLElement).style.borderColor).toBe('rgb(0, 0, 0)');
    });

    it('follows a change of team', async () => {
        await profile({ tak_group: 'Blue', tak_role: 'Medic' });
        const wrapper = await show('Medic, Blue team');

        await profile({ tak_group: 'Cyan' });
        await vi.waitFor(() => expect(wrapper.find('[data-test="own-team"]').attributes('title')).toBe('Medic, Cyan team'));
    });

    it('is not drawn before the profile is there', async () => {
        await show(null);
    });
});
