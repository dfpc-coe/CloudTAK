import crypto from 'node:crypto';
import type { Response } from 'express';
import type { AnyRequest } from '../../../common/auth.js';
import { Type, Static } from '@sinclair/typebox';
import type { TSchema } from '@sinclair/typebox';
import { inArray, sql } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import type Config from '../../../common/config.js';
import { Profile, ScimGroup } from '../../../common/schema.js';
import { ScimGroupDirection } from '../../../common/enums.js';
import UserControl from './user.js';
import { stringify } from '../../../common/stringify.js';

export const SCIM_USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const SCIM_GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';
export const SCIM_LIST_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
export const SCIM_PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
export const SCIM_ERROR_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:Error';
export const SCIM_CONTENT_TYPE = 'application/scim+json';

export function scimBody<T extends TSchema>(schema: T): Record<string, T> {
    return {
        'application/json': schema,
        [SCIM_CONTENT_TYPE]: schema,
    };
}

export const ScimName = Type.Object({
    formatted: Type.Optional(Type.String()),
    givenName: Type.Optional(Type.String()),
    familyName: Type.Optional(Type.String()),
});

export const ScimEmail = Type.Object({
    value: Type.String(),
    type: Type.Optional(Type.String()),
    primary: Type.Optional(Type.Boolean()),
});

export const ScimUserBody = Type.Object({
    schemas: Type.Optional(Type.Array(Type.String())),
    userName: Type.String({ minLength: 1 }),
    externalId: Type.Optional(Type.String()),
    name: Type.Optional(ScimName),
    displayName: Type.Optional(Type.String()),
    emails: Type.Optional(Type.Array(ScimEmail)),
    active: Type.Optional(Type.Boolean()),
});

export const ScimPatchBody = Type.Object({
    schemas: Type.Optional(Type.Array(Type.String())),
    Operations: Type.Array(Type.Object({
        op: Type.String(),
        path: Type.Optional(Type.String()),
        value: Type.Optional(Type.Unknown()),
    }), { minItems: 1 }),
});

export const ScimUser = Type.Object({
    schemas: Type.Array(Type.String()),
    id: Type.String(),
    userName: Type.String(),
    externalId: Type.Optional(Type.String()),
    name: Type.Object({
        formatted: Type.String(),
    }),
    displayName: Type.String(),
    emails: Type.Array(ScimEmail),
    active: Type.Boolean(),
    meta: Type.Object({
        resourceType: Type.Literal('User'),
        created: Type.String(),
        lastModified: Type.String(),
        location: Type.String(),
    }),
});

export const ScimUserList = Type.Object({
    schemas: Type.Array(Type.String()),
    totalResults: Type.Integer(),
    startIndex: Type.Integer(),
    itemsPerPage: Type.Integer(),
    Resources: Type.Array(ScimUser),
});

export const ScimMember = Type.Object({
    value: Type.String({ minLength: 1 }),
    display: Type.Optional(Type.String()),
});

export const ScimGroupBody = Type.Object({
    schemas: Type.Optional(Type.Array(Type.String())),
    displayName: Type.String({ minLength: 1 }),
    externalId: Type.Optional(Type.String()),
    members: Type.Optional(Type.Array(ScimMember)),
});

export const ScimGroupResource = Type.Object({
    schemas: Type.Array(Type.String()),
    id: Type.String(),
    displayName: Type.String(),
    externalId: Type.Optional(Type.String()),
    members: Type.Array(ScimMember),
    meta: Type.Object({
        resourceType: Type.Literal('Group'),
        created: Type.String(),
        lastModified: Type.String(),
        location: Type.String(),
    }),
});

export const ScimGroupList = Type.Object({
    schemas: Type.Array(Type.String()),
    totalResults: Type.Integer(),
    startIndex: Type.Integer(),
    itemsPerPage: Type.Integer(),
    Resources: Type.Array(ScimGroupResource),
});

export type ScimPrefixSettings = {
    prefix: string;
};

export type ScimGroupSettings = {
    agency?: ScimPrefixSettings;
    tak?: ScimPrefixSettings;
};

export type ScimTakGroup = {
    name: string;
    direction: ScimGroupDirection;
};

export type ScimGroupRef = {
    displayName: string;
    stored?: InferSelectModel<typeof ScimGroup>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ScimGroupInput = {
    displayName?: string;
    externalId?: string | null;
    members?: string[];
    addMembers?: string[];
    removeMembers?: string[];
};

export const ScimError = Type.Object({
    schemas: Type.Array(Type.String()),
    status: Type.String(),
    scimType: Type.Optional(Type.String()),
    detail: Type.String(),
});

export type ScimUserInput = {
    name?: Static<typeof ScimName>;
    externalId?: string | null;
    active?: boolean;
};

const ScimTypeByStatus: Record<number, string> = {
    400: 'invalidValue',
    409: 'uniqueness',
};

/**
 * Respond with an RFC 7644 formatted error document
 */
function isPublicError(err: unknown): err is Err {
    return typeof err === 'object' && err !== null && (err as Error).name === 'PublicError';
}

export function scimRespond(err: unknown, res: Response): void {
    const status = isPublicError(err) ? Number(err.status) : 500;
    const detail = isPublicError(err) ? err.safe : 'Internal Server Error';

    if (status === 500) console.error(err);

    const scimType = err instanceof ScimErr ? err.scimType : ScimTypeByStatus[status];

    res.status(status).type(SCIM_CONTENT_TYPE).send({
        schemas: [SCIM_ERROR_SCHEMA],
        status: String(status),
        ...(scimType ? { scimType } : {}),
        detail,
    });
}

export class ScimErr extends Err {
    scimType?: string;

    constructor(status: number, safe: string, scimType?: string) {
        super(status, null, safe, status >= 500);
        this.scimType = scimType;
    }
}

function memberValues(members: unknown): string[] {
    const list = Array.isArray(members) ? members : [members];

    const values = list.map((member) => {
        if (typeof member === 'string') return member;
        if (member && typeof member === 'object' && 'value' in member) return String((member as { value: unknown }).value);
        return '';
    }).map(value => value.trim().toLowerCase()).filter(Boolean);

    return Array.from(new Set(values));
}

function formatName(name?: Static<typeof ScimName>): string | undefined {
    if (!name) return undefined;
    if (name.formatted && name.formatted.trim()) return name.formatted.trim();
    const parts = [name.givenName, name.familyName].filter(part => part && part.trim());
    return parts.length ? parts.join(' ') : undefined;
}

export default class ScimControl {
    config: Config;
    userControl: UserControl;

    constructor(config: Config) {
        this.config = config;
        this.userControl = new UserControl(config);
    }

    /**
     * Ensure SCIM is enabled and the request carries the configured bearer token
     */
    async auth(req: AnyRequest): Promise<void> {
        const settings = await this.config.models.Setting.typedMany({
            'scim::enabled': false,
            'scim::token': '',
        });

        if (!settings['scim::enabled']) {
            throw new ScimErr(403, 'SCIM provisioning is not enabled');
        }

        if (!settings['scim::token']) {
            throw new ScimErr(403, 'SCIM token has not been configured');
        }

        const [scheme, presented] = String(req.header('authorization') || '').split(' ');

        if (!scheme || scheme.toLowerCase() !== 'bearer' || !presented) {
            throw new ScimErr(401, 'Bearer authorization is required');
        }

        const expected = crypto.createHash('sha256').update(settings['scim::token']).digest();
        const actual = crypto.createHash('sha256').update(presented).digest();

        if (!crypto.timingSafeEqual(expected, actual)) {
            throw new ScimErr(401, 'Invalid SCIM token');
        }
    }

    location(username: string): string {
        return `${this.config.API_URL}/api/scim/v2/Users/${encodeURIComponent(username)}`;
    }

    serialize(profile: InferSelectModel<typeof Profile>): Static<typeof ScimUser> {
        return {
            schemas: [SCIM_USER_SCHEMA],
            id: profile.username,
            userName: profile.username,
            ...(profile.external_id ? { externalId: profile.external_id } : {}),
            name: {
                formatted: profile.name || '',
            },
            displayName: profile.name || '',
            emails: [{
                value: profile.username,
                type: 'work',
                primary: true,
            }],
            active: !profile.disabled,
            meta: {
                resourceType: 'User',
                created: profile.created,
                lastModified: profile.updated,
                location: this.location(profile.username),
            },
        };
    }

    /**
     * Parse the subset of the SCIM filter grammar that Identity Providers use for
     * lookups - a single equality on the username or externalId attribute
     */
    static parseFilter(filter?: string): { username?: string; external_id?: string } | undefined {
        if (!filter || !filter.trim()) return undefined;

        const match = filter.trim().match(/^(userName|emails(?:\.value)?|externalId|id)\s+eq\s+"((?:[^"\\]|\\.)*)"$/i);

        if (!match) {
            throw new ScimErr(400, 'Only "userName eq \\"value\\"" filters are supported', 'invalidFilter');
        }

        const value = match[2].replace(/\\(.)/g, '$1');

        if (match[1].toLowerCase() === 'externalid') return { external_id: value };

        return { username: value.toLowerCase() };
    }

    async from(id: string): Promise<InferSelectModel<typeof Profile>> {
        try {
            return await this.config.models.Profile.from(id.toLowerCase());
        } catch (err) {
            if (isPublicError(err) && Number(err.status) === 404) {
                throw new ScimErr(404, `User ${id} not found`);
            }

            throw err;
        }
    }

    async list(opts: {
        filter?: string;
        startIndex: number;
        count: number;
    }): Promise<Static<typeof ScimUserList>> {
        const { total, items: profiles } = await this.config.models.Profile.page({
            ...ScimControl.parseFilter(opts.filter),
            limit: opts.count,
            offset: opts.startIndex - 1,
        });

        return {
            schemas: [SCIM_LIST_SCHEMA],
            totalResults: Number(total),
            startIndex: opts.startIndex,
            itemsPerPage: profiles.length,
            Resources: profiles.map(profile => this.serialize(profile)),
        };
    }

    async externalAvailable(externalId: string): Promise<void> {
        if (await this.config.models.Profile.fromExternal(externalId)) {
            throw new ScimErr(409, `externalId ${externalId} is already in use`, 'uniqueness');
        }
    }

    async create(body: Static<typeof ScimUserBody>): Promise<InferSelectModel<typeof Profile>> {
        const username = body.userName.trim().toLowerCase();

        let existing: InferSelectModel<typeof Profile> | undefined;
        try {
            existing = await this.config.models.Profile.from(username);
        } catch (err) {
            if (!isPublicError(err) || Number(err.status) !== 404) throw err;
        }

        if (existing) {
            throw new ScimErr(409, `User ${username} already exists`, 'uniqueness');
        }

        if (body.externalId) await this.externalAvailable(body.externalId);

        // A null auth marks a provisioned user - the certificate is issued on their first login
        const profile = await this.userControl.generate({
            username,
            name: formatName(body.name) ?? 'Unknown',
            external_id: body.externalId || null,
            auth: null,
            last_login: null,
            disabled: body.active === false,
        });

        return profile;
    }

    async update(
        profile: InferSelectModel<typeof Profile>,
        input: ScimUserInput,
    ): Promise<InferSelectModel<typeof Profile>> {
        const patch: Partial<InferSelectModel<typeof Profile>> = {};

        const name = formatName(input.name);
        if (name !== undefined) patch.name = name;

        if (input.active !== undefined) patch.disabled = !input.active;

        if (input.externalId !== undefined && (input.externalId || null) !== profile.external_id) {
            if (input.externalId) await this.externalAvailable(input.externalId);
            patch.external_id = input.externalId || null;
        }

        if (Object.keys(patch).length) {
            profile = await this.config.models.Profile.commit(profile.username, {
                ...patch,
                updated: new Date().toISOString(),
            });
        }

        if (input.active === false) {
            await this.revokeSessions(profile.username);
        }

        return profile;
    }

    /**
     * Apply RFC 7644 PatchOp operations - unsupported paths (including displayName,
     * which never touches the user's callsign) are ignored so that Identity
     * Providers sending their full attribute mapping do not fail
     */
    static patchInput(operations: Static<typeof ScimPatchBody>['Operations'], id: string): ScimUserInput {
        const input: ScimUserInput = {};

        const assign = (path: string, value: unknown) => {
            const key = path.toLowerCase();

            if (key === 'active') {
                input.active = typeof value === 'string' ? value.toLowerCase() === 'true' : Boolean(value);
            } else if (key === 'name.formatted' || key === 'name.givenname' || key === 'name.familyname') {
                input.name = input.name || {};
                const field = key.split('.')[1] === 'formatted' ? 'formatted' : key.split('.')[1] === 'givenname' ? 'givenName' : 'familyName';
                input.name[field] = value === null || value === undefined ? '' : stringify(value);
            } else if (key === 'name' && value && typeof value === 'object') {
                input.name = { ...(input.name || {}), ...(value as Static<typeof ScimName>) };
            } else if (key === 'externalid') {
                input.externalId = value === null || value === undefined ? null : stringify(value);
            } else if (key === 'username') {
                if (String(value).trim().toLowerCase() !== id.toLowerCase()) {
                    throw new ScimErr(400, 'userName cannot be changed', 'mutability');
                }
            }
        };

        for (const operation of operations) {
            const op = operation.op.toLowerCase();

            if (op !== 'replace' && op !== 'add') {
                if (op === 'remove') continue;
                throw new ScimErr(400, `Unsupported PatchOp operation: ${operation.op}`, 'invalidValue');
            }

            if (operation.path) {
                assign(operation.path, operation.value);
            } else if (operation.value && typeof operation.value === 'object') {
                for (const [path, value] of Object.entries(operation.value as Record<string, unknown>)) {
                    assign(path, value);
                }
            } else {
                throw new ScimErr(400, 'PatchOp operation requires a path or an object value', 'invalidValue');
            }
        }

        return input;
    }

    /**
     * Deprovision a user - the Profile is retained (it is referenced by the
     * user's data) but is disabled and all login sessions are removed
     */
    async deprovision(profile: InferSelectModel<typeof Profile>): Promise<void> {
        await this.update(profile, { active: false });
    }

    groupLocation(id: string): string {
        return `${this.config.API_URL}/api/scim/v2/Groups/${id}`;
    }

    /**
     * Stored Groups are addressed by their UUID. Every other Group is addressed by a
     * reversible encoding of its displayName so an Identity Provider can address the
     * Group on later syncs - Agency Groups persist their membership as Profile.agency_admin
     */
    static groupId(displayName: string): string {
        return Buffer.from(displayName, 'utf8').toString('base64url');
    }

    static groupName(id: string): string {
        const displayName = Buffer.from(id, 'base64url').toString('utf8');

        const control = Array.from(displayName).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);

        if (!displayName || control || ScimControl.groupId(displayName) !== id) {
            throw new ScimErr(404, `Group ${id} not found`);
        }

        return displayName;
    }

    /**
     * Agency & TAK Server Group settings - each is undefined when its provisioning is disabled
     */
    async groupSettings(): Promise<ScimGroupSettings> {
        const settings = await this.config.models.Setting.typedMany({
            'scim::enabled': false,
            'scim::agency::enabled': false,
            'scim::agency::prefix': '',
            'scim::group::enabled': false,
            'scim::group::prefix': '',
        });

        return {
            agency: settings['scim::agency::enabled'] ? { prefix: settings['scim::agency::prefix'] } : undefined,
            tak: settings['scim::enabled'] && settings['scim::group::enabled'] ? { prefix: settings['scim::group::prefix'] } : undefined,
        };
    }

    /**
     * Whether an Identity Provider provisions the stored Groups - otherwise they
     * mirror the TAK Server Groups
     */
    async groupProvisioning(): Promise<boolean> {
        const settings = await this.config.models.Setting.typedMany({
            'scim::enabled': false,
            'scim::group::enabled': false,
        });

        return settings['scim::enabled'] && settings['scim::group::enabled'];
    }

    /**
     * Clear the stored Groups when who provisions them changed from `previous` -
     * Groups of an Identity Provider and Groups mirrored from the TAK Server are
     * never mixed. Returns whether the Groups now have to be synced from the TAK Server
     */
    async groupReset(previous: boolean): Promise<boolean> {
        const provisioning = await this.groupProvisioning();
        if (provisioning === previous) return false;

        await this.config.models.ScimGroup.clear();

        return !provisioning;
    }

    /**
     * The Agency a Group displayName of the form `<prefix><Agency ID>` maps to
     */
    static agencyId(displayName: string, settings?: ScimPrefixSettings): number | undefined {
        if (!settings || !displayName.startsWith(settings.prefix)) return undefined;

        const suffix = displayName.slice(settings.prefix.length);
        if (!/^[1-9]\d*$/.test(suffix)) return undefined;

        const id = Number(suffix);
        return Number.isSafeInteger(id) ? id : undefined;
    }

    /**
     * The TAK Server Group a Group displayName of the form `<prefix><TAK Server Group>` maps
     * to - a `_READ` or `_WRITE` suffix limits the Group to a single direction
     */
    static takGroup(displayName: string, settings?: ScimPrefixSettings): ScimTakGroup | undefined {
        if (!settings || !displayName.startsWith(settings.prefix)) return undefined;

        let name = displayName.slice(settings.prefix.length);
        let direction = ScimGroupDirection.BOTH;

        if (/_READ$/i.test(name)) {
            name = name.slice(0, -'_READ'.length);
            direction = ScimGroupDirection.OUT;
        } else if (/_WRITE$/i.test(name)) {
            name = name.slice(0, -'_WRITE'.length);
            direction = ScimGroupDirection.IN;
        }

        name = name.trim();

        return name ? { name, direction } : undefined;
    }

    async agencyMembers(agency: number): Promise<string[]> {
        const profiles = await this.config.models.Profile.pool
            .select({ username: Profile.username })
            .from(Profile)
            .where(sql`${Profile.agency_admin} @> ${JSON.stringify([agency])}::text::jsonb`)
            .orderBy(Profile.username);

        return profiles.map(profile => profile.username);
    }

    /**
     * Make the Agency Admins of an Agency exactly the given usernames - usernames
     * without a Profile are ignored
     */
    async setAgencyMembers(agency: number, usernames: string[]): Promise<string[]> {
        const wanted = new Set(usernames);
        const current = new Set(await this.agencyMembers(agency));

        const changes = [
            ...usernames.filter(username => !current.has(username)),
            ...Array.from(current).filter(username => !wanted.has(username)),
        ];

        if (!changes.length) return Array.from(current);

        const profiles = await this.config.models.Profile.pool
            .select()
            .from(Profile)
            .where(inArray(Profile.username, changes));

        for (const profile of profiles) {
            const agency_admin = (profile.agency_admin || []).filter(id => id !== agency);
            if (wanted.has(profile.username)) agency_admin.push(agency);

            await this.config.models.Profile.commit(profile.username, {
                agency_admin: agency_admin.sort((a, b) => a - b),
                updated: new Date().toISOString(),
            });
        }

        return await this.agencyMembers(agency);
    }

    serializeGroup(group: {
        displayName: string;
        externalId?: string | null;
        members?: string[];
        stored?: InferSelectModel<typeof ScimGroup>;
    }): Static<typeof ScimGroupResource> {
        const id = group.stored ? group.stored.id : ScimControl.groupId(group.displayName);
        const now = new Date().toISOString();

        return {
            schemas: [SCIM_GROUP_SCHEMA],
            id,
            displayName: group.displayName,
            ...(group.externalId ? { externalId: group.externalId } : {}),
            members: (group.members || []).map(value => ({ value, display: value })),
            meta: {
                resourceType: 'Group',
                created: group.stored ? group.stored.created : now,
                lastModified: group.stored ? group.stored.updated : now,
                location: this.groupLocation(id),
            },
        };
    }

    serializeStored(
        stored: InferSelectModel<typeof ScimGroup>,
        members: string[],
    ): Static<typeof ScimGroupResource> {
        return this.serializeGroup({
            displayName: stored.display_name,
            externalId: stored.external_id,
            members,
            stored,
        });
    }

    async storedMembers(id: string): Promise<string[]> {
        return (await this.config.models.ScimGroup.members([id])).get(id) || [];
    }

    /**
     * The displayName a Group ID addresses, along with the stored Group of that name -
     * Groups are only stored while TAK Server Group provisioning is enabled
     */
    async groupResolve(id: string, settings: ScimGroupSettings): Promise<ScimGroupRef> {
        if (UUID.test(id)) {
            const stored = settings.tak ? await this.config.models.ScimGroup.fromId(id.toLowerCase()) : undefined;
            if (!stored) throw new ScimErr(404, `Group ${id} not found`);

            return { displayName: stored.display_name, stored };
        }

        const displayName = ScimControl.groupName(id);

        return {
            displayName,
            stored: settings.tak ? await this.config.models.ScimGroup.fromDisplayName(displayName) : undefined,
        };
    }

    async group(id: string): Promise<Static<typeof ScimGroupResource>> {
        const settings = await this.groupSettings();
        const ref = await this.groupResolve(id, settings);

        return await this.groupNamed(settings, ref.displayName, ref.stored);
    }

    /**
     * A Group by displayName - stored Groups list their members and Agency Groups
     * their current Agency Admins
     */
    async groupNamed(
        settings: ScimGroupSettings,
        displayName: string,
        stored?: InferSelectModel<typeof ScimGroup>,
    ): Promise<Static<typeof ScimGroupResource>> {
        if (stored) return this.serializeStored(stored, await this.storedMembers(stored.id));

        const agency = ScimControl.agencyId(displayName, settings.agency);

        return this.serializeGroup({
            displayName,
            members: agency === undefined ? [] : await this.agencyMembers(agency),
        });
    }

    static parseGroupFilter(filter?: string): { attribute: 'displayName' | 'externalId' | 'id'; value: string } | undefined {
        if (!filter || !filter.trim()) return undefined;

        const match = filter.trim().match(/^(displayName|externalId|id)\s+eq\s+"((?:[^"\\]|\\.)*)"$/i);

        if (!match) {
            throw new ScimErr(400, 'Only "displayName eq \\"value\\"" and "externalId eq \\"value\\"" filters are supported', 'invalidFilter');
        }

        const attribute = match[1].toLowerCase() === 'displayname' ? 'displayName' : match[1].toLowerCase() === 'externalid' ? 'externalId' : 'id';

        return { attribute, value: match[2].replace(/\\(.)/g, '$1') };
    }

    async groupList(opts: {
        filter?: string;
        startIndex: number;
        count: number;
    }): Promise<Static<typeof ScimGroupList>> {
        const filter = ScimControl.parseGroupFilter(opts.filter);
        const settings = await this.groupSettings();

        if (!filter) {
            const { total, items } = settings.tak
                ? await this.config.models.ScimGroup.page({ limit: opts.count, offset: opts.startIndex - 1 })
                : { total: 0, items: [] };

            const members = await this.config.models.ScimGroup.members(items.map(item => item.id));

            return {
                schemas: [SCIM_LIST_SCHEMA],
                totalResults: Number(total),
                startIndex: opts.startIndex,
                itemsPerPage: items.length,
                Resources: items.map(item => this.serializeStored(item, members.get(item.id) || [])),
            };
        }

        const groups: Static<typeof ScimGroupResource>[] = [];

        if (filter.attribute === 'externalId') {
            const stored = settings.tak ? await this.config.models.ScimGroup.fromExternal(filter.value) : undefined;
            if (stored) groups.push(await this.groupNamed(settings, stored.display_name, stored));
        } else if (filter.attribute === 'displayName') {
            const displayName = filter.value.trim();

            if (displayName) {
                const stored = settings.tak ? await this.config.models.ScimGroup.fromDisplayName(displayName) : undefined;
                groups.push(await this.groupNamed(settings, displayName, stored));
            }
        } else {
            try {
                groups.push(await this.group(filter.value));
            } catch (err) {
                if (!isPublicError(err) || Number(err.status) !== 404) throw err;
            }
        }

        const page = opts.startIndex === 1 ? groups.slice(0, opts.count) : [];

        return {
            schemas: [SCIM_LIST_SCHEMA],
            totalResults: groups.length,
            startIndex: opts.startIndex,
            itemsPerPage: page.length,
            Resources: page,
        };
    }

    /**
     * Write a Group, replacing `previous` when given - an Agency Group's members become
     * that Agency's Admins, a TAK Server Group is stored with its members and a previous
     * Group that no longer maps to the same Agency or TAK Server Group is released
     */
    async groupWrite(
        settings: ScimGroupSettings,
        previous: ScimGroupRef | undefined,
        next: {
            displayName: string;
            externalId?: string | null;
            members: string[];
        },
    ): Promise<Static<typeof ScimGroupResource>> {
        const displayName = next.displayName.trim();
        if (!displayName) throw new ScimErr(400, 'displayName cannot be empty', 'invalidValue');

        const before = previous ? ScimControl.agencyId(previous.displayName, settings.agency) : undefined;
        const agency = ScimControl.agencyId(displayName, settings.agency);
        const tak = agency === undefined ? ScimControl.takGroup(displayName, settings.tak) : undefined;

        const existing = tak ? await this.config.models.ScimGroup.fromDisplayName(displayName) : undefined;

        if (previous?.stored && existing && existing.id !== previous.stored.id) {
            throw new ScimErr(409, `Group ${displayName} already exists`, 'uniqueness');
        }

        const stored = previous?.stored || existing;

        const external_id = next.externalId === undefined ? (stored?.external_id ?? null) : (next.externalId || null);

        if (tak && external_id && external_id !== stored?.external_id) {
            const other = await this.config.models.ScimGroup.fromExternal(external_id);

            if (other && other.id !== stored?.id) {
                throw new ScimErr(409, `externalId ${external_id} is already in use`, 'uniqueness');
            }
        }

        let members = next.members;

        if (before !== undefined && before !== agency) await this.setAgencyMembers(before, []);
        if (agency !== undefined) members = await this.setAgencyMembers(agency, members);

        if (!tak) {
            if (stored) await this.config.models.ScimGroup.delete(stored.id);

            return this.serializeGroup({
                displayName,
                externalId: next.externalId,
                members,
            });
        }

        const values = {
            display_name: displayName,
            external_id,
            name: tak.name,
            direction: tak.direction,
            ...(stored?.name === tak.name ? {} : await this.config.models.ScimGroup.takFields(tak.name)),
        };

        const group = stored
            ? await this.config.models.ScimGroup.commit(stored.id, { ...values, updated: new Date().toISOString() })
            : await this.config.models.ScimGroup.generate(values);

        await this.config.models.ScimGroup.setMembers(group.id, members);

        return this.serializeStored(group, await this.storedMembers(group.id));
    }

    async groupCreate(body: Static<typeof ScimGroupBody>, previousId?: string): Promise<Static<typeof ScimGroupResource>> {
        const settings = await this.groupSettings();
        const previous = previousId === undefined ? undefined : await this.groupResolve(previousId, settings);

        return await this.groupWrite(settings, previous, {
            displayName: body.displayName,
            externalId: body.externalId,
            members: memberValues(body.members || []),
        });
    }

    async groupUpdate(id: string, input: ScimGroupInput): Promise<Static<typeof ScimGroupResource>> {
        const settings = await this.groupSettings();
        const previous = await this.groupResolve(id, settings);
        const agency = ScimControl.agencyId(previous.displayName, settings.agency);

        let members: string[];
        if (input.members) {
            members = [...input.members];
        } else if (previous.stored) {
            members = await this.storedMembers(previous.stored.id);
        } else if (agency !== undefined) {
            members = await this.agencyMembers(agency);
        } else {
            members = [];
        }

        if (input.addMembers) {
            members = Array.from(new Set([...members, ...input.addMembers]));
        }

        if (input.removeMembers) {
            const remove = new Set(input.removeMembers);
            members = members.filter(member => !remove.has(member));
        }

        return await this.groupWrite(settings, previous, {
            displayName: input.displayName === undefined ? previous.displayName : input.displayName,
            externalId: input.externalId,
            members,
        });
    }

    /**
     * Delete a Group - a stored Group is removed and an Agency Group releases its Agency Admins
     */
    async groupDelete(id: string): Promise<void> {
        const settings = await this.groupSettings();
        const previous = await this.groupResolve(id, settings);

        if (previous.stored) await this.config.models.ScimGroup.delete(previous.stored.id);

        const agency = ScimControl.agencyId(previous.displayName, settings.agency);

        if (agency !== undefined) await this.setAgencyMembers(agency, []);
    }

    /**
     * Apply RFC 7644 PatchOp operations to a Group - displayName, externalId and
     * members are supported, including the `members[value eq "id"]` remove form
     */
    static groupPatchInput(operations: Static<typeof ScimPatchBody>['Operations']): ScimGroupInput {
        const input: ScimGroupInput = {};

        const assign = (op: string, path: string, value: unknown) => {
            const key = path.trim();
            const lower = key.toLowerCase();

            if (lower === 'displayname') {
                if (op === 'remove') throw new ScimErr(400, 'displayName cannot be removed', 'mutability');
                input.displayName = stringify(value ?? '');
            } else if (lower === 'externalid') {
                input.externalId = op === 'remove' || value === null || value === undefined ? null : stringify(value);
            } else if (lower === 'members') {
                if (op === 'replace') {
                    input.members = memberValues(value ?? []);
                } else if (op === 'add') {
                    input.addMembers = [...(input.addMembers || []), ...memberValues(value ?? [])];
                } else if (value === undefined || value === null) {
                    input.members = [];
                } else {
                    input.removeMembers = [...(input.removeMembers || []), ...memberValues(value)];
                }
            } else if (lower.startsWith('members[')) {
                const match = key.match(/^members\[\s*value\s+eq\s+"((?:[^"\\]|\\.)*)"\s*\]$/i);

                if (!match) throw new ScimErr(400, `Unsupported members filter path: ${path}`, 'invalidPath');

                const member = match[1].replace(/\\(.)/g, '$1');

                if (op === 'remove') {
                    input.removeMembers = [...(input.removeMembers || []), ...memberValues(member)];
                } else {
                    input.addMembers = [...(input.addMembers || []), ...memberValues(member)];
                }
            }
        };

        for (const operation of operations) {
            const op = operation.op.toLowerCase();

            if (op !== 'replace' && op !== 'add' && op !== 'remove') {
                throw new ScimErr(400, `Unsupported PatchOp operation: ${operation.op}`, 'invalidValue');
            }

            if (operation.path) {
                assign(op, operation.path, operation.value);
            } else if (operation.value && typeof operation.value === 'object') {
                for (const [path, value] of Object.entries(operation.value as Record<string, unknown>)) {
                    assign(op, path, value);
                }
            } else {
                throw new ScimErr(400, 'PatchOp operation requires a path or an object value', 'invalidValue');
            }
        }

        return input;
    }

    async revokeSessions(username: string): Promise<void> {
        await this.userControl.revokeSessions(username);
    }
}
