import { describe, expect, it } from 'vitest';
import { isNotificationBlockedInBrowser, NOTIFICATIONS_BLOCKED } from './permission-blocked.ts';
describe('isNotificationBlockedInBrowser', () => {
    it('is true for denied notifications in a browser', () => {
        expect(isNotificationBlockedInBrowser('notification', 'denied', false)).toBe(true);
    });
    it('leaves the phone app alone, which sends the user to its settings', () => {
        expect(isNotificationBlockedInBrowser('notification', 'denied', true)).toBe(false);
    });
    it('leaves every other state and permission alone', () => {
        for (const status of ['prompt', 'granted', 'unsupported', 'unknown']) {
            expect(isNotificationBlockedInBrowser('notification', status, false)).toBe(false);
        }
        expect(isNotificationBlockedInBrowser('location', 'denied', false)).toBe(false);
        expect(isNotificationBlockedInBrowser('camera', 'denied', false)).toBe(false);
    });
    it('says what to do and does not offer another try', () => {
        expect(NOTIFICATIONS_BLOCKED).toContain('private window');
        expect(NOTIFICATIONS_BLOCKED).toContain('continue without');
        expect(NOTIFICATIONS_BLOCKED.toLowerCase()).not.toContain('try again');
    });
});
