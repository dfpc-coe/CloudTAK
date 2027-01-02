/**
 * Time zone values of the display settings `display::time_zone` (organisation default and the
 * user's own choice): `Device Default` follows the device the app runs on, `UTC`, or the
 * name of an IANA time zone such as `Pacific/Auckland`.
 */
export const DEVICE_TIME_ZONE = 'Device Default';
/** Whether a value is a time zone the settings accept */
export function isTimeZone(value: unknown): boolean {
    if (typeof value !== 'string' || !value) return false;
    if (value === DEVICE_TIME_ZONE || value === 'UTC') return true;
    try {
        new Intl.DateTimeFormat('en-GB', { timeZone: value });
        return true;
    } catch {
        return false;
    }
}
/** The time zones to choose from: the device's, UTC, then every named zone */
export function timeZoneOptions(): string[] {
    const named = Intl.supportedValuesOf('timeZone').filter((zone) => zone !== 'UTC');
    return [DEVICE_TIME_ZONE, 'UTC', ...named];
}
