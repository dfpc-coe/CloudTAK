import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

const profile = vi.hoisted(() => ({ display_speed: 'mi/h', display_distance: 'mile' }) as Record<string, string>);
const navigation = vi.hoisted(() => ({
    mode: 'point',
    callsign: 'Destination',
    state: { remaining: 18.52, offRoute: 0, bearing: 90 }
}));

vi.mock('../../base/profile.ts', () => ({
    default: { get: async (key: string) => ({ value: profile[key] }) }
}));
vi.mock('../../stores/map.ts', () => ({ useMapStore: () => ({ gpsSpeed: 10 }) }));
vi.mock('./navigation.ts', () => ({ useNavigationStore: () => navigation }));

import Navigating from './Navigating.vue';

async function show(speed: string) {
    profile.display_speed = speed;

    const wrapper = mount(Navigating, { global: { stubs: { TablerIconButton: true } } });
    await flushPromises();
    return wrapper.text();
}

describe('Navigating, speed units', () => {
    it.each([
        ['m/s', '10m/s'],
        ['km/h', '36km/h'],
        ['mi/h', '22mph']
    ])('shows the speed in %s', async (unit, shown) => {
        expect((await show(unit)).replace(/\s/g, '')).toContain(shown);
    });
});
