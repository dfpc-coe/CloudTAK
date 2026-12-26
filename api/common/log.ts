/** Replace the value of every `token` query parameter so that it is never written to a log */
export function redactURL(url: string): string {
    return url.replace(/([?&]token=)[^&#\s]*/gi, '$1[REDACTED]');
}
