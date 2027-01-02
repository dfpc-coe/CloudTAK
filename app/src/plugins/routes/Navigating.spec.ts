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

async function show(speed: string, distance = 'mile', remaining = 18.52) {
    profile.display_speed = speed;
    profile.display_distance = distance;
    navigation.state.remaining = remaining;

    const wrapper = mount(Navigating, { global: { stubs: { TablerIconButton: true } } });
    await flushPromises();
    return wrapper.text();
}

describe('Navigating, speed and distance units', () => {
    it.each([
        ['m/s', '10m/s'],
        ['km/h', '36km/h'],
        ['mi/h', '22mph'],
        ['knots', '19kt']
    ])('shows the speed in %s', async (unit, shown) => {
        expect((await show(unit)).replace(/\s/g, '')).toContain(shown);
    });

    it('shows the distance in nautical miles, and in metres under a tenth of one', async () => {
        expect(await show('knots', 'nautical mile')).toContain('10.0 NM');
        expect(await show('knots', 'nautical mile', 0.15)).toContain('150 m');
    });
});
