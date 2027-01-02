import { beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ android: true }));
const compass = vi.hoisted(() => ({ emit: undefined as unknown as (value: number) => void }));

vi.mock('../../utils/capacitor.ts', () => ({
    isNativePlatform: () => true,
    isAndroidPlatform: () => platform.android
}));
vi.mock('@capgo/capacitor-compass', () => ({
    CapgoCompass: {
        addListener: async (_: string, listener: (event: { value: number }) => void) => {
            compass.emit = (value) => listener({ value });
            return { remove: async () => undefined };
        },
        startListening: async () => undefined,
        stopListening: async () => undefined
    }
}));

import { OrientationPermission } from './orientation.ts';
import { magneticDeclination } from './declination.ts';

const wellington = { lat: -41.28, lng: 174.77 };

async function listen(location: typeof wellington | null) {
    const headings: Array<number | null> = [];
    const permission = new OrientationPermission({
        setPermissionStatus: vi.fn()
    } as unknown as ConstructorParameters<typeof OrientationPermission>[0]);
    await permission.addListener((heading) => headings.push(heading), { getLocation: () => location });
    return headings;
}

beforeEach(() => {
    platform.android = true;
});

describe('OrientationPermission native compass', () => {
    it('converts the magnetic heading of Android to true north', async () => {
        const headings = await listen(wellington);
        compass.emit(350);

        const expected = (350 + magneticDeclination(wellington.lat, wellington.lng)!) % 360;
        expect(headings[0]).toBeCloseTo(expected, 5);
        // Magnetic north is more than 20 degrees east of true north in Wellington
        expect(headings[0]).toBeGreaterThan(10);
    });

    it('leaves it as reported without a location', async () => {
        const headings = await listen(null);
        compass.emit(100);
        expect(headings).toEqual([100]);
    });

    it('passes the true heading of iOS through', async () => {
        platform.android = false;
        const headings = await listen(wellington);
        compass.emit(100);
        expect(headings).toEqual([100]);
    });
});
