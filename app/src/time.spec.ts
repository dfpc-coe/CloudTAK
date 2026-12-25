import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatTime, formatTimeTitle, isTimeZone, timeZoneOptions, withoutUnchangedTimeSettings, zoneLabel } from './time.ts';

// 13 December 2026, 08:24:28 UTC, which is 21:24 in Auckland (NZDT, UTC+13) and 00:24 in Los Angeles
const MOMENT = Date.UTC(2026, 11, 13, 8, 24, 28, 510);

describe('formatTime', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 13, 9, 0, 0)));
    });
    afterEach(() => vi.useRealTimers());

    it('shows the full time with the year first and the zone named, on a 24 hour clock', () => {
        expect(formatTime(MOMENT, { timeZone: 'UTC', clock: '24 Hour' })).toBe('2026-12-13 08:24 UTC');
        expect(formatTime(MOMENT, { timeZone: 'Pacific/Auckland', clock: '24 Hour' })).toMatch(/^2026-12-13 21:24 (NZDT|GMT\+13)$/);
    });

    it('shows a 12 hour clock with AM or PM, and the day changes with the zone', () => {
        expect(formatTime(MOMENT, { timeZone: 'UTC', clock: '12 Hour' })).toBe('2026-12-13 8:24 AM UTC');
        expect(formatTime(MOMENT, { timeZone: 'Pacific/Auckland', clock: '12 Hour' })).toMatch(/^2026-12-13 9:24 PM /);
        expect(formatTime(MOMENT, { timeZone: 'America/Los_Angeles', clock: '12 Hour' })).toMatch(/^2026-12-13 12:24 AM /);
    });

    it('writes midnight as 00:00 on a 24 hour clock and 12:00 AM on a 12 hour clock', () => {
        const midnight = Date.UTC(2026, 11, 13, 0, 0, 0);
        expect(formatTime(midnight, { timeZone: 'UTC', clock: '24 Hour' })).toBe('2026-12-13 00:00 UTC');
        expect(formatTime(midnight, { timeZone: 'UTC', clock: '12 Hour' })).toBe('2026-12-13 12:00 AM UTC');
    });

    it('is the same for a date, a number and a string', () => {
        const options = { timeZone: 'UTC', clock: '24 Hour' as const };
        const expected = formatTime(MOMENT, options);
        expect(formatTime(new Date(MOMENT), options)).toBe(expected);
        expect(formatTime('2026-12-13T08:24:28.510Z', options)).toBe(expected);
    });

    it('short: only the time for today, the day for another day, and the year for another year', () => {
        const options = { style: 'short' as const, timeZone: 'UTC', clock: '24 Hour' as const };
        expect(formatTime(MOMENT, options)).toBe('08:24');
        expect(formatTime(Date.UTC(2026, 11, 10, 6, 3), options)).toBe('10 Dec 06:03');
        expect(formatTime(Date.UTC(2025, 5, 2, 18, 5), options)).toBe('2 Jun 2025 18:05');
        expect(formatTime(MOMENT, { ...options, clock: '12 Hour' })).toBe('8:24 AM');
    });

    it('short: today is the day in the zone shown, not in UTC', () => {
        // 09:00 UTC is 22:00 on the 13th in Auckland, and 01:00 on the 13th in Los Angeles
        const earlier = Date.UTC(2026, 11, 12, 20, 0);
        expect(formatTime(earlier, { style: 'short', timeZone: 'Pacific/Auckland', clock: '24 Hour' })).toBe('09:00');
        expect(formatTime(earlier, { style: 'short', timeZone: 'UTC', clock: '24 Hour' })).toBe('12 Dec 20:00');
    });

    it('iso is UTC with a Z, whatever the zone', () => {
        expect(formatTime(MOMENT, { style: 'iso', timeZone: 'Pacific/Auckland' })).toBe('2026-12-13T08:24:28.510Z');
    });

    it('relative says how long ago', () => {
        expect(formatTime(Date.UTC(2026, 11, 13, 8, 54), { style: 'relative' })).toBe('6 minutes ago');
    });

    it('follows the device for Device Default, and for a zone the browser does not know', () => {
        const device = formatTime(MOMENT, { timeZone: 'Device Default', clock: '24 Hour' });
        expect(formatTime(MOMENT, { timeZone: 'Mars/Olympus_Mons', clock: '24 Hour' })).toBe(device);
        expect(formatTime(MOMENT, { clock: '24 Hour' })).toBe(device);
    });

    it('says Invalid date for a value that is not a moment', () => {
        expect(formatTime('yesterday-ish')).toBe('Invalid date');
        expect(formatTime(Number.NaN)).toBe('Invalid date');
    });
});

describe('formatTimeTitle', () => {
    it('adds the same moment in UTC when the zone shown is not UTC', () => {
        expect(formatTimeTitle(MOMENT, { timeZone: 'Pacific/Auckland', clock: '24 Hour' })).toMatch(/^2026-12-13 21:24 (NZDT|GMT\+13) \(2026-12-13 08:24 UTC\)$/);
        expect(formatTimeTitle(MOMENT, { timeZone: 'UTC', clock: '24 Hour' })).toBe('2026-12-13 08:24 UTC');
    });
});

describe('zones', () => {
    it('knows a named zone, UTC and the device, and not a made-up name', () => {
        expect(isTimeZone('Pacific/Auckland')).toBe(true);
        expect(isTimeZone('UTC')).toBe(true);
        expect(isTimeZone('Device Default')).toBe(true);
        expect(isTimeZone('Mars/Olympus_Mons')).toBe(false);
    });

    it('offers the device and UTC first, then every zone once', () => {
        const options = timeZoneOptions();
        expect(options.slice(0, 2)).toEqual(['Device Default', 'UTC']);
        expect(options).toContain('Pacific/Auckland');
        expect(new Set(options).size).toBe(options.length);
    });

    it('labels UTC, and gives something for any other zone', () => {
        expect(zoneLabel(MOMENT, 'UTC')).toBe('UTC');
        expect(zoneLabel(MOMENT, 'Pacific/Auckland')).toMatch(/NZDT|GMT\+13/);
        expect(zoneLabel('not a date', 'UTC')).toBe('');
    });
});

describe('withoutUnchangedTimeSettings', () => {
    const page = { display_stale: '10 Minutes', display_time_zone: 'Pacific/Auckland', display_clock: '24 Hour' };

    it('leaves the time zone and the clock out when something else was changed, so they keep following the organisation', () => {
        expect(withoutUnchangedTimeSettings(page, 'display_stale')).toEqual({ display_stale: '10 Minutes' });
    });

    it('keeps only the one the user changed', () => {
        expect(withoutUnchangedTimeSettings(page, 'display_time_zone')).toEqual({ display_stale: '10 Minutes', display_time_zone: 'Pacific/Auckland' });
        expect(withoutUnchangedTimeSettings(page, 'display_clock')).toEqual({ display_stale: '10 Minutes', display_clock: '24 Hour' });
    });

    it('does not change the profile it is given', () => {
        withoutUnchangedTimeSettings(page, 'display_stale');
        expect(page.display_time_zone).toBe('Pacific/Auckland');
    });
});
