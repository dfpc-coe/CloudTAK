import type { Request, Response } from 'express';
import type morgan from 'morgan';

/** Replace the value of every `token` query parameter so that it is never written to a log */
export function redactURL(url: string): string {
    return url.replace(/([?&]token=)[^&#\s"]*/gi, '$1[REDACTED]');
}

/** The morgan `combined` format with `token` query parameters redacted from the URL and referrer */
export const logFormat: morgan.FormatFn<Request, Response> = (tokens, req, res) => {
    return redactURL([
        tokens['remote-addr'](req, res) ?? '-',
        '-',
        tokens['remote-user'](req, res) ?? '-',
        `[${tokens.date(req, res, 'clf')}]`,
        `"${tokens.method(req, res)} ${tokens.url(req, res)} HTTP/${tokens['http-version'](req, res)}"`,
        tokens.status(req, res) ?? '-',
        tokens.res(req, res, 'content-length') ?? '-',
        `"${tokens.referrer(req, res) ?? '-'}"`,
        `"${tokens['user-agent'](req, res) ?? '-'}"`,
    ].join(' '));
};
