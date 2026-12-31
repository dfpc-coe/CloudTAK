import { describe, expect, it } from 'vitest';
import { COORD_MODES, coordModeAt, coordModesAt, formatCoordPair, parseCoordPair, validateCoordPair } from './coordinateFormat.ts';

describe('coordinateFormat', () => {
    const lat = 39.739236;
    const lng = -104.990251;

    it('supports all configured coordinate modes', () => {
        expect(COORD_MODES.map((mode) => mode.value)).toEqual(['dd', 'dm', 'dms', 'mgrs', 'utm', 'bng']);
    });

    it.each(COORD_MODES.map((mode) => mode.value).filter((mode) => mode !== 'bng'))('round-trips %s coordinates', (mode) => {
        const formatted = formatCoordPair(lat, lng, mode);
        const parsed = parseCoordPair(formatted, mode);

        expect(parsed[0]).toBeCloseTo(lat, mode === 'mgrs' ? 3 : 4);
        expect(parsed[1]).toBeCloseTo(lng, mode === 'mgrs' ? 3 : 4);
        expect(validateCoordPair(formatted, mode)).toBe('');
    });

    it('parses signed decimal coordinate pairs', () => {
        expect(parseCoordPair('39.135606, -110.0', 'dd')).toEqual([39.135606, -110]);
        expect(validateCoordPair('39.135606, -110.0', 'dd')).toBe('');
    });

    it.each([
        [52.65798, 1.71605, 'TG 51409 13177'],
        [51.5072, -0.1276, 'TQ 30043 80358'],
        [55.9533, -3.1883, 'NT 25897 74001'],
        [60.1545, -1.1494, 'HU 47323 41416'],
        [50.0661, -5.7147, 'SW 34264 25054'],
    ])('formats %f, %f as %s', (bngLat, bngLng, expected) => {
        expect(formatCoordPair(bngLat, bngLng, 'bng')).toBe(expected);

        const parsed = parseCoordPair(expected, 'bng');
        expect(parsed[0]).toBeCloseTo(bngLat, 4);
        expect(parsed[1]).toBeCloseTo(bngLng, 4);
        expect(validateCoordPair(expected, 'bng')).toBe('');
    });

    it('parses BNG references at lower precision, unspaced and as numeric eastings and northings', () => {
        const full = parseCoordPair('TG 51409 13177', 'bng');

        expect(parseCoordPair('tg5140913177', 'bng')).toEqual(full);
        expect(parseCoordPair('651409, 313177', 'bng')).toEqual(full);

        const coarse = parseCoordPair('TG 514 131', 'bng');
        expect(coarse[0]).toBeCloseTo(full[0], 2);
        expect(coarse[1]).toBeCloseTo(full[1], 2);
    });

    it.each([
        ['13T DE 78 27', 40.0005, -105.25],
        ['13T DE', 40.0005, -105.25],
        ['55H BR 48132 69183', -39.99, 144.05],
        ['47E PJ', -63.9967, 101.9691],
    ])('parses %s in a grid square that crosses the edge of a latitude band', (text, expectedLat, expectedLng) => {
        expect(text.startsWith(formatCoordPair(expectedLat, expectedLng, 'mgrs').slice(0, 6))).toBe(true);

        const parsed = parseCoordPair(text, 'mgrs');
        expect(Math.abs(parsed[0] - expectedLat)).toBeLessThan(1);
        expect(Math.abs(parsed[1] - expectedLng)).toBeLessThan(2);
    });

    function metres(a: [number, number], b: [number, number]): number {
        const rad = (deg: number): number => deg * Math.PI / 180;
        const dLat = rad(b[0] - a[0]);
        const dLng = rad(b[1] - a[1]);
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
        return 6371000 * 2 * Math.asin(Math.sqrt(h));
    }

    function mgrsRoundTripFailures(points: Array<[number, number]>): string[] {
        const failures: string[] = [];

        for (const point of points) {
            const [zone, square, easting, northing] = formatCoordPair(point[0], point[1], 'mgrs').split(' ');

            for (const precision of [0, 1, 2, 3, 4, 5]) {
                const text = `${zone} ${square} ${easting.slice(0, precision)} ${northing.slice(0, precision)}`.trim();
                const cell = 100000 / 10 ** precision;
                const distance = metres(parseCoordPair(text, 'mgrs'), point);

                if (!(distance <= cell * 1.5 + 5)) {
                    failures.push(`${text} from ${point[0]}, ${point[1]} is ${Math.round(distance)} m away`);
                }
            }
        }

        return failures;
    }

    it('round-trips MGRS at every precision across the globe', () => {
        const points: Array<[number, number]> = [];

        for (let y = -79.63; y < 84; y += 1) {
            for (let x = -179.71; x < 180; x += 1) {
                points.push([y, x]);
            }
        }

        expect(mgrsRoundTripFailures(points)).toEqual([]);
    });

    it('round-trips MGRS on both sides of every latitude band edge in every zone', () => {
        const points: Array<[number, number]> = [];

        for (let zone = 1; zone <= 60; zone++) {
            const central = (zone - 1) * 6 - 177;

            for (let edge = -80; edge <= 72; edge += 8) {
                for (const y of [edge + 0.001, edge + 0.2, edge - 0.001, edge - 0.2]) {
                    if (y < -80) continue;

                    for (const x of [central - 2.999, central - 1.5, central, central + 1.5, central + 2.999]) {
                        points.push([y, x]);
                    }
                }
            }
        }

        expect(mgrsRoundTripFailures(points)).toEqual([]);
    });

    it.each([
        ['32V', 60.39, 5.32],
        ['32V', 58.97, 3.01],
        ['31V', 60.5, 2.5],
        ['31X', 78.5, 8.99],
        ['33X', 78.22, 15.65],
        ['33X', 72.01, 9.01],
        ['35X', 79.9, 21.01],
        ['37X', 80.1, 33.01],
        ['37X', 83.99, 41.99],
    ])('round-trips MGRS in the widened zone %s', (zone, expectedLat, expectedLng) => {
        expect(formatCoordPair(expectedLat, expectedLng, 'mgrs').startsWith(zone)).toBe(true);
        expect(mgrsRoundTripFailures([[expectedLat, expectedLng]])).toEqual([]);
    });

    it('detects BNG references without a mode', () => {
        expect(parseCoordPair('TG 51409 13177')).toEqual(parseCoordPair('TG 51409 13177', 'bng'));
    });

    it.each([
        ['London', 51.5074, -0.1276],
        ['south of the equator', -0.25, 36.8],
        ['south-west of the origin', -0.5, -0.5],
        ['Sydney', -33.87, 151.21],
        ['Buenos Aires', -34.6, -58.38],
    ])('keeps the sign of DM and DMS coordinates at %s', (_name, expectedLat, expectedLng) => {
        for (const mode of ['dm', 'dms'] as const) {
            const parsed = parseCoordPair(formatCoordPair(expectedLat, expectedLng, mode), mode);
            expect(parsed[0]).toBeCloseTo(expectedLat, 4);
            expect(parsed[1]).toBeCloseTo(expectedLng, 4);
        }
    });

    it.each([
        ['39.7N 104.9W'],
        ['N 39.7 W 104.9'],
        ['N39.7 W104.9'],
        ['39.7 N, 104.9 W'],
        ['39.7°N 104.9°W'],
        ['39.70N 104.90W'],
        ['104.9W 39.7N'],
        ['39.7; -104.9'],
        ['39° 42\' N, 104° 54\' W'],
        ['39° 42\' 0" N 104° 54\' 0" W'],
        ['39 42 0 -104 54 0'],
        ['39°42′0″N 104°54′0″W'],
    ])('reads %s as 39.7, -104.9', (text) => {
        const parsed = parseCoordPair(text, 'dd');
        expect(parsed[0]).toBeCloseTo(39.7, 9);
        expect(parsed[1]).toBeCloseTo(-104.9, 9);
    });

    it.each([
        ['39° 60\', -104° 54\''],
        ['39° 42\' 60", -104° 54\' 0"'],
        ['39.5° 42\', -104° 54\''],
    ])('rejects %s', (text) => {
        expect(validateCoordPair(text, 'dms')).not.toBe('');
    });

    it('shows a typed coordinate unchanged in every mode', () => {
        const typed: Array<[string, 'dd' | 'dm' | 'dms' | 'mgrs' | 'utm' | 'bng']> = [
            ['13S EC 12345 67890', 'mgrs'],
            ['55H BR 48132 69183', 'mgrs'],
            ['13S 512345 4267890', 'utm'],
            ['56H 334786 6252070', 'utm'],
            ['TQ 30080 80396', 'bng'],
            ['NN 16667 71285', 'bng'],
            ['39° 44\' 21", -104° 59\' 24"', 'dms'],
            ['-33° 52\' 12.34", 151° 12\' 36.56"', 'dms'],
            ['39° 44.5\', -104° 59.25\'', 'dm'],
            ['-0° 7.656\', -0° 30\'', 'dm'],
            ['39.739236, -104.990251', 'dd'],
        ];

        for (const [text, mode] of typed) {
            const parsed = parseCoordPair(text, mode);
            expect(formatCoordPair(parsed[0], parsed[1], mode)).toBe(text);
        }
    });

    it('formats the same text again after a round trip across the globe', () => {
        const failures: string[] = [];

        for (let y = -79.63; y < 84; y += 3) {
            for (let x = -179.71; x < 180; x += 3) {
                for (const mode of ['dd', 'dm', 'dms', 'utm', 'mgrs'] as const) {
                    const text = formatCoordPair(y, x, mode);
                    const parsed = parseCoordPair(text, mode);
                    const again = formatCoordPair(parsed[0], parsed[1], mode);

                    if (again !== text || metres(parsed, [y, x]) > 2) {
                        failures.push(`${mode} "${text}" from ${y}, ${x} became "${again}"`);
                    }
                }
            }
        }

        for (let y = 50.03; y < 60; y += 0.25) {
            for (let x = -6.02; x < 1.7; x += 0.25) {
                const text = formatCoordPair(y, x, 'bng');
                if (text === 'Outside BNG area') continue;

                const parsed = parseCoordPair(text, 'bng');
                const again = formatCoordPair(parsed[0], parsed[1], 'bng');

                if (again !== text) failures.push(`bng "${text}" from ${y}, ${x} became "${again}"`);
            }
        }

        expect(failures).toEqual([]);
    });

    it('formats whole minutes and seconds without a negative or 60 second remainder', () => {
        const failures: string[] = [];

        for (let degrees = -89; degrees <= 89; degrees++) {
            for (let minutes = 0; minutes < 60; minutes++) {
                const dd = degrees + Math.sign(degrees || 1) * minutes / 60;
                const sign = degrees < 0 ? '-' : '';

                const dm = formatCoordPair(dd, dd, 'dm');
                const dms = formatCoordPair(dd, dd, 'dms');

                if (dm !== `${sign}${Math.abs(degrees)}° ${minutes}', ${sign}${Math.abs(degrees)}° ${minutes}'`) failures.push(dm);
                if (dms !== `${sign}${Math.abs(degrees)}° ${minutes}' 0", ${sign}${Math.abs(degrees)}° ${minutes}' 0"`) failures.push(dms);
            }
        }

        expect(failures).toEqual([]);
    });

    it('formats decimal degrees without an exponent or a truncation error', () => {
        expect(formatCoordPair(0.0000001, -0.0000005, 'dd')).toBe('0.0000001, -0.0000005');
        expect(validateCoordPair(formatCoordPair(0.0000001, -0.0000005, 'dd'), 'dd')).toBe('');

        expect(formatCoordPair(8.7, 4.35, 'dd', 2)).toBe('8.7, 4.35');
        expect(formatCoordPair(-64.834246, 129.046069, 'dd', 6)).toBe('-64.834246, 129.046069');
        expect(formatCoordPair(-39.123456789, -104.987654321, 'dd', 6)).toBe('-39.123456, -104.987654');
    });

    it('formats a position on the antimeridian in zone 1', () => {
        expect(formatCoordPair(10, 180, 'utm')).toBe(formatCoordPair(10, -180, 'utm'));
        expect(formatCoordPair(10, 180, 'mgrs')).toBe(formatCoordPair(10, -180, 'mgrs'));
        expect(formatCoordPair(10, 180, 'utm').startsWith('1P ')).toBe(true);
    });

    it('reports a position beyond the UTM latitudes', () => {
        expect(formatCoordPair(85, 10, 'utm')).toBe('Too far North');
        expect(formatCoordPair(-81, 10, 'utm')).toBe('Too far South');
    });

    it.each([
        ['13S 5000000 4400000', 'utm'],
        ['13S 50000 4400000', 'utm'],
        ['13S 500000 44000000', 'utm'],
        ['13X DE 12345 67890', 'mgrs'],
        ['13C DE 12345 67890', 'mgrs'],
        ['13S AA', 'mgrs'],
        ['13S HA 12345 67890', 'mgrs'],
        ['32X MH 12345 67890', 'mgrs'],
        ['34X MH', 'mgrs'],
        ['36X MH', 'mgrs'],
    ] as const)('rejects %s, which is not on the %s grid', (text, mode) => {
        expect(validateCoordPair(text, mode)).not.toBe('');
    });

    it('reports positions and references outside the grid', () => {
        expect(formatCoordPair(lat, lng, 'bng')).toBe('Outside BNG area');
        expect(validateCoordPair('TG 5140 131', 'bng')).not.toBe('');
        expect(validateCoordPair('AA 00000 00000', 'bng')).not.toBe('');
        expect(validateCoordPair('900000, 100000', 'bng')).not.toBe('');
    });

    it('lists only the modes defined at a location', () => {
        const values = (at: [number, number]) => coordModesAt(at[0], at[1]).map((mode) => mode.value);

        expect(values([51.5072, -0.1276])).toEqual(['dd', 'dm', 'dms', 'mgrs', 'utm', 'bng']);
        expect(values([lat, lng])).toEqual(['dd', 'dm', 'dms', 'mgrs', 'utm']);
        expect(values([-85, 0])).toEqual(['dd', 'dm', 'dms']);
        expect(values([88, 0])).toEqual(['dd', 'dm', 'dms']);
    });

    it('excludes BNG inside its bounding box but off the grid', () => {
        expect(coordModesAt(53.27, -9.05).map((mode) => mode.value)).not.toContain('bng');
    });

    it('falls back when the preferred mode is not defined at a location', () => {
        expect(coordModeAt('bng', 51.5072, -0.1276)).toBe('bng');
        expect(coordModeAt('bng', lat, lng)).toBe('dd');
        expect(coordModeAt('mgrs', -85, 0)).toBe('dd');
        expect(coordModeAt('mgrs', lat, lng)).toBe('mgrs');
    });
});
