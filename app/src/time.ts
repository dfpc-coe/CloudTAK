/**
 * The one place that turns a moment into text.
 *
 * Every time that is shown to a person goes through `formatTime`, so that a time looks the same on
 * every screen, always says which time zone it is in, and follows the zone and the 12 or 24 hour clock
 * that the organisation set (Admin, Config, Display) or the user chose (Settings, Display).
 *
 * Styles:
 * - `full`     `2026-12-13 21:24 NZDT`. The year comes first, so it reads the same in every country
 * - `short`    `21:24` for today, `13 Dec 21:24` for another day of this year, `13 Dec 2025 21:24` otherwise
 * - `relative` `5 minutes ago`
 * - `iso`      `2026-12-13T08:24:28.510Z`, always UTC, for technical views
 *
 * The function does not read any setting: callers pass the zone and the clock (the `Time` component and
 * `useTimeSettings` do that), which keeps it plain and testable.
 */
import timediff from './timediff.ts';

export type TimeStyle = 'full' | 'short' | 'relative' | 'iso';
export type TimeInput = string | number | Date;
/** `Device Default` follows the device, the others are what the setting says */
export type ClockSetting = 'Device Default' | '12 Hour' | '24 Hour';

/** The value of a time zone setting that follows the device */
export const DEVICE_TIME_ZONE = 'Device Default';
export const CLOCK_OPTIONS: ClockSetting[] = ['Device Default', '12 Hour', '24 Hour'];

export type TimeOptions = {
    style?: TimeStyle;
    /** The setting: `Device Default`, `UTC` or a time zone name such as `Pacific/Auckland` */
    timeZone?: string;
    clock?: ClockSetting;
    /** The moment that is "now", in milliseconds. Defaults to the current time */
    now?: number;
};

/** The time zones to choose from: the device's, UTC, then every named zone */
export function timeZoneOptions(): string[] {
    const named = Intl.supportedValuesOf('timeZone').filter((zone) => zone !== 'UTC');
    return [DEVICE_TIME_ZONE, 'UTC', ...named];
}

/** Whether the text names a time zone the browser knows */
export function isTimeZone(value: string): boolean {
    if (value === DEVICE_TIME_ZONE || value === 'UTC') return true;
    try {
        new Intl.DateTimeFormat('en-GB', { timeZone: value });
        return true;
    } catch {
        return false;
    }
}

/** The zone to give to `Intl`: undefined is the device's. A setting the browser does not know is the device's too */
function intlZone(setting: string | undefined): string | undefined {
    if (!setting || setting === DEVICE_TIME_ZONE) return undefined;
    return isTimeZone(setting) ? setting : undefined;
}

function toDate(input: TimeInput): Date | undefined {
    const date = input instanceof Date ? input : new Date(input);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Whether the device shows a 12 hour clock, for the setting `Device Default` */
function deviceUses12Hour(): boolean {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 === true;
}

function uses12Hour(clock: ClockSetting | undefined): boolean {
    if (clock === '12 Hour') return true;
    if (clock === '24 Hour') return false;
    return deviceUses12Hour();
}

type Parts = {
    year: string;
    month: string;
    day: string;
    monthName: string;
    hour: string;
    minute: string;
    period: string;
};

function parts(date: Date, zone: string | undefined, twelve: boolean): Parts {
    const read = (options: Intl.DateTimeFormatOptions, locale: string): Record<string, string> => {
        const out: Record<string, string> = {};
        for (const part of new Intl.DateTimeFormat(locale, { timeZone: zone, ...options }).formatToParts(date)) {
            out[part.type] = part.value;
        }
        return out;
    };
    const day = read({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-GB');
    const name = read({ month: 'short' }, 'en-GB');
    const clock = twelve
        ? read({ hour: 'numeric', minute: '2-digit', hour12: true }, 'en-US')
        : read({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'en-GB');
    return {
        year: day.year,
        month: day.month,
        day: day.day,
        monthName: name.month,
        hour: clock.hour,
        minute: clock.minute,
        period: twelve ? (clock.dayPeriod || '').toUpperCase() : '',
    };
}

/** `NZDT`, `PST`, `UTC`, or `GMT+13` where the browser has no abbreviation for the zone */
export function zoneLabel(input: TimeInput, timeZone?: string): string {
    const date = toDate(input);
    if (!date) return '';
    const zone = intlZone(timeZone);
    // The name of the zone is the device's own (`NZDT` in New Zealand), which falls back to `GMT+13` where it has none
    const label = new Intl.DateTimeFormat(undefined, { timeZone: zone, timeZoneName: 'short' })
        .formatToParts(date)
        .find((part) => part.type === 'timeZoneName')?.value;
    return label || zone || 'UTC';
}

function clockText(p: Parts, twelve: boolean): string {
    return twelve ? `${p.hour}:${p.minute} ${p.period}` : `${p.hour}:${p.minute}`;
}

/** The profile keys of the time zone and the clock */
export const TIME_SETTING_KEYS = ['display_time_zone', 'display_clock'] as const;

/**
 * A profile to save, without the time zone and the clock unless one of them is what the user changed. Until
 * the user chooses, both follow the organisation's default, which the page shows as if it were the user's own:
 * saving the whole page would turn that default into a choice and an organisation that later changes it
 * would no longer reach that user.
 */
export function withoutUnchangedTimeSettings<T extends Record<string, unknown>>(profile: T, changedKey: string): T {
    const out: Record<string, unknown> = { ...profile };
    for (const key of TIME_SETTING_KEYS) {
        if (key !== changedKey) delete out[key];
    }
    return out as T;
}

/** A moment as text. An input that is not a date gives `Invalid date` */
export function formatTime(input: TimeInput, options: TimeOptions = {}): string {
    const date = toDate(input);
    if (!date) return 'Invalid date';

    const style = options.style ?? 'full';
    if (style === 'iso') return date.toISOString();
    if (style === 'relative') return timediff(date.getTime());

    const zone = intlZone(options.timeZone);
    const twelve = uses12Hour(options.clock);
    const p = parts(date, zone, twelve);

    if (style === 'full') {
        return `${p.year}-${p.month}-${p.day} ${clockText(p, twelve)} ${zoneLabel(date, options.timeZone)}`;
    }

    // short: the day is read in the same zone as the time, so "today" is the viewer's today
    const now = parts(new Date(options.now ?? Date.now()), zone, twelve);
    if (p.year === now.year && p.month === now.month && p.day === now.day) return clockText(p, twelve);
    const day = `${Number(p.day)} ${p.monthName}`;
    return p.year === now.year ? `${day} ${clockText(p, twelve)}` : `${day} ${p.year} ${clockText(p, twelve)}`;
}

/** The text for the tooltip of a time: the full time, and the same moment in UTC when that is not the zone shown */
export function formatTimeTitle(input: TimeInput, options: TimeOptions = {}): string {
    const date = toDate(input);
    if (!date) return '';
    const local = formatTime(date, { ...options, style: 'full' });
    if (local.endsWith(' UTC')) return local;
    return `${local} (${formatTime(date, { ...options, style: 'full', timeZone: 'UTC' })})`;
}
