import semver from 'semver';
import type { Request } from 'express';

/**
 * Version a CloudTAK client declared in `X-Requested-With: CloudTAK/<version>`
 * - null for a client that predates the header or is not a CloudTAK client
 */
export function clientVersion(req: Pick<Request, 'headers'>): string | null {
    const header = req.headers['x-requested-with'];
    const match = /^CloudTAK\/(\S+)$/.exec(String(Array.isArray(header) ? header[0] : header ?? ''));

    return match ? semver.valid(match[1]) : null;
}

/**
 * True when the client declared a version that satisfies the semver range
 */
export function clientSatisfies(req: Pick<Request, 'headers'>, range: string): boolean {
    const version = clientVersion(req);

    return version !== null && semver.satisfies(version, range, { includePrerelease: true });
}
