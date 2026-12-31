/**
 * A browser that has denied notifications never shows the prompt again: a second
 * request resolves "denied" at once. The user can only change it in the site
 * settings, so a "try again" button on the web does nothing.
 *
 * The page cannot tell why it is denied. A private window is denied on purpose,
 * and the browsers keep it indistinguishable from the user choosing Block (Chrome
 * delays the answer by a random second or two), so the text covers every cause.
 */
export const NOTIFICATIONS_BLOCKED = 'Notifications are blocked by your browser. This always happens in a private window, and also when they were blocked in the site settings. You can continue without them.';
export function isNotificationBlockedInBrowser(type: string, status: string, native: boolean): boolean {
    return !native && type === 'notification' && status === 'denied';
}
