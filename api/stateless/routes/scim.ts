import { Type } from '@sinclair/typebox';
import type { Static } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import type ConfigStateless from '../config.js';
import ScimControl, {
    ScimErr,
    ScimUser,
    ScimUserList,
    ScimUserBody,
    ScimPatchBody,
    ScimGroupResource,
    ScimGroupList,
    ScimGroupBody,
    scimRespond,
    SCIM_USER_SCHEMA,
    SCIM_GROUP_SCHEMA,
    SCIM_LIST_SCHEMA,
    SCIM_CONTENT_TYPE,
    scimBody,
} from '../lib/control/scim.js';

const ScimDiscoveryList = Type.Object({
    schemas: Type.Array(Type.String()),
    totalResults: Type.Integer(),
    startIndex: Type.Integer(),
    itemsPerPage: Type.Integer(),
    Resources: Type.Array(Type.Unknown()),
});

const security = [{ scimAuth: [] }];

type ScimAttribute = {
    name: string;
    type: string;
    multiValued: boolean;
    required: boolean;
    mutability: string;
    returned: string;
    uniqueness?: string;
    caseExact?: boolean;
    subAttributes?: ScimAttribute[];
};

function attribute(name: string, type: string, opts: Partial<Omit<ScimAttribute, 'name' | 'type'>> = {}): ScimAttribute {
    return {
        name,
        type,
        multiValued: false,
        required: false,
        mutability: 'readWrite',
        returned: 'default',
        ...opts,
    };
}

export default async function router(schema: Schema, config: ConfigStateless) {
    const scim = new ScimControl(config);

    await schema.get('/scim/v2/ServiceProviderConfig', {
        name: 'SCIM Service Provider Config',
        group: 'SCIM',
        security,
        description: 'SCIM 2.0 Service Provider capabilities - authenticated with the admin configured SCIM token',
        res: Type.Object({
            schemas: Type.Array(Type.String()),
            patch: Type.Object({ supported: Type.Boolean() }),
            bulk: Type.Object({ supported: Type.Boolean(), maxOperations: Type.Integer(), maxPayloadSize: Type.Integer() }),
            filter: Type.Object({ supported: Type.Boolean(), maxResults: Type.Integer() }),
            changePassword: Type.Object({ supported: Type.Boolean() }),
            sort: Type.Object({ supported: Type.Boolean() }),
            etag: Type.Object({ supported: Type.Boolean() }),
            authenticationSchemes: Type.Array(Type.Object({
                type: Type.String(),
                name: Type.String(),
                description: Type.String(),
            })),
        }),
    }, async (req, res) => {
        try {
            await scim.auth(req);

            res.type(SCIM_CONTENT_TYPE).json({
                schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
                patch: { supported: true },
                bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
                filter: { supported: true, maxResults: 1000 },
                changePassword: { supported: false },
                sort: { supported: false },
                etag: { supported: false },
                authenticationSchemes: [{
                    type: 'oauthbearertoken',
                    name: 'OAuth Bearer Token',
                    description: 'Authentication scheme using the SCIM token configured by a CloudTAK administrator',
                }],
            });
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.get('/scim/v2/ResourceTypes', {
        name: 'SCIM Resource Types',
        group: 'SCIM',
        security,
        description: 'SCIM 2.0 Resource Types supported by CloudTAK',
        res: ScimDiscoveryList,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            res.type(SCIM_CONTENT_TYPE).json({
                schemas: [SCIM_LIST_SCHEMA],
                totalResults: 2,
                startIndex: 1,
                itemsPerPage: 2,
                Resources: [{
                    schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'],
                    id: 'User',
                    name: 'User',
                    endpoint: '/Users',
                    schema: SCIM_USER_SCHEMA,
                    meta: {
                        resourceType: 'ResourceType',
                        location: `${config.API_URL}/api/scim/v2/ResourceTypes/User`,
                    },
                }, {
                    schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'],
                    id: 'Group',
                    name: 'Group',
                    endpoint: '/Groups',
                    schema: SCIM_GROUP_SCHEMA,
                    meta: {
                        resourceType: 'ResourceType',
                        location: `${config.API_URL}/api/scim/v2/ResourceTypes/Group`,
                    },
                }],
            });
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.get('/scim/v2/Schemas', {
        name: 'SCIM Schemas',
        group: 'SCIM',
        security,
        description: 'SCIM 2.0 Schemas supported by CloudTAK',
        res: ScimDiscoveryList,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            res.type(SCIM_CONTENT_TYPE).json({
                schemas: [SCIM_LIST_SCHEMA],
                totalResults: 2,
                startIndex: 1,
                itemsPerPage: 2,
                Resources: [{
                    schemas: ['urn:ietf:params:scim:schemas:core:2.0:Schema'],
                    id: SCIM_USER_SCHEMA,
                    name: 'User',
                    description: 'CloudTAK User',
                    attributes: [
                        attribute('userName', 'string', { required: true, mutability: 'immutable', uniqueness: 'server', caseExact: false }),
                        attribute('name', 'complex', {
                            subAttributes: [
                                attribute('formatted', 'string'),
                                attribute('givenName', 'string'),
                                attribute('familyName', 'string'),
                            ],
                        }),
                        attribute('displayName', 'string', { mutability: 'readOnly' }),
                        attribute('emails', 'complex', { multiValued: true, mutability: 'readOnly' }),
                        attribute('active', 'boolean'),
                    ],
                    meta: {
                        resourceType: 'Schema',
                        location: `${config.API_URL}/api/scim/v2/Schemas/${SCIM_USER_SCHEMA}`,
                    },
                }, {
                    schemas: ['urn:ietf:params:scim:schemas:core:2.0:Schema'],
                    id: SCIM_GROUP_SCHEMA,
                    name: 'Group',
                    description: 'CloudTAK Group - Groups named <prefix><Agency ID> manage Agency membership when Agency provisioning is enabled, Groups named <prefix><TAK Server Group> are stored with their members when TAK Server Group provisioning is enabled, other Groups are accepted but not stored',
                    attributes: [
                        attribute('displayName', 'string', { required: true, uniqueness: 'server', caseExact: true }),
                        attribute('externalId', 'string'),
                        attribute('members', 'complex', {
                            multiValued: true,
                            subAttributes: [
                                attribute('value', 'string', { required: true }),
                                attribute('display', 'string', { mutability: 'readOnly' }),
                            ],
                        }),
                    ],
                    meta: {
                        resourceType: 'Schema',
                        location: `${config.API_URL}/api/scim/v2/Schemas/${SCIM_GROUP_SCHEMA}`,
                    },
                }],
            });
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.get('/scim/v2/Users', {
        name: 'SCIM List Users',
        group: 'SCIM',
        security,
        description: 'List Users - supports the `userName eq "value"` filter',
        query: Type.Object({
            filter: Type.Optional(Type.String()),
            startIndex: Type.Integer({ default: 1, minimum: 1 }),
            count: Type.Integer({ default: 100, minimum: 0, maximum: 1000 }),
        }),
        res: ScimUserList,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            const list = await scim.list({
                filter: req.query.filter,
                startIndex: req.query.startIndex,
                count: req.query.count,
            });

            res.type(SCIM_CONTENT_TYPE).json(list);
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.post('/scim/v2/Users', {
        name: 'SCIM Create User',
        group: 'SCIM',
        security,
        description: 'Provision a User - the TAK certificate is issued on their first login',
        body: scimBody(ScimUserBody),
        res: ScimUser,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            const profile = await scim.create(req.body as Static<typeof ScimUserBody>);

            res.status(201).type(SCIM_CONTENT_TYPE).json(scim.serialize(profile));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.get('/scim/v2/Users/:id', {
        name: 'SCIM Get User',
        group: 'SCIM',
        security,
        description: 'Get a User by ID (username)',
        params: Type.Object({
            id: Type.String(),
        }),
        res: ScimUser,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            const profile = await scim.from(req.params.id);

            res.type(SCIM_CONTENT_TYPE).json(scim.serialize(profile));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.put('/scim/v2/Users/:id', {
        name: 'SCIM Replace User',
        group: 'SCIM',
        security,
        description: 'Replace a User - the userName is immutable',
        params: Type.Object({
            id: Type.String(),
        }),
        body: scimBody(ScimUserBody),
        res: ScimUser,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            const body = req.body as Static<typeof ScimUserBody>;
            let profile = await scim.from(req.params.id);

            if (body.userName.trim().toLowerCase() !== profile.username) {
                throw new ScimErr(400, 'userName cannot be changed', 'mutability');
            }

            profile = await scim.update(profile, {
                name: body.name,
                externalId: body.externalId,
                active: body.active ?? true,
            });

            res.type(SCIM_CONTENT_TYPE).json(scim.serialize(profile));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.patch('/scim/v2/Users/:id', {
        name: 'SCIM Patch User',
        group: 'SCIM',
        security,
        description: 'Patch a User - supports add/replace of active & name',
        params: Type.Object({
            id: Type.String(),
        }),
        body: scimBody(ScimPatchBody),
        res: ScimUser,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            let profile = await scim.from(req.params.id);

            const input = ScimControl.patchInput((req.body as Static<typeof ScimPatchBody>).Operations, profile.username);

            profile = await scim.update(profile, input);

            res.type(SCIM_CONTENT_TYPE).json(scim.serialize(profile));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.get('/scim/v2/Groups', {
        name: 'SCIM List Groups',
        group: 'SCIM',
        security,
        description: 'List stored Groups - supports the `displayName eq "value"` and `externalId eq "value"` filters',
        query: Type.Object({
            filter: Type.Optional(Type.String()),
            startIndex: Type.Integer({ default: 1, minimum: 1 }),
            count: Type.Integer({ default: 100, minimum: 0, maximum: 1000 }),
        }),
        res: ScimGroupList,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            const list = await scim.groupList({
                filter: req.query.filter,
                startIndex: req.query.startIndex,
                count: req.query.count,
            });

            res.type(SCIM_CONTENT_TYPE).json(list);
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.post('/scim/v2/Groups', {
        name: 'SCIM Create Group',
        group: 'SCIM',
        security,
        description: 'Create a Group - when Agency provisioning is enabled a Group named <prefix><Agency ID> makes its members the members of that Agency and when TAK Server Group provisioning is enabled a Group named <prefix><TAK Server Group> is stored with its members. Other Groups are not stored and the returned id encodes the displayName so the Group can be addressed on later syncs',
        body: scimBody(ScimGroupBody),
        res: ScimGroupResource,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            res.status(201).type(SCIM_CONTENT_TYPE).json(await scim.groupCreate(req.body as Static<typeof ScimGroupBody>));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.get('/scim/v2/Groups/:id', {
        name: 'SCIM Get Group',
        group: 'SCIM',
        security,
        description: 'Get a Group by ID',
        params: Type.Object({
            id: Type.String(),
        }),
        res: ScimGroupResource,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            res.type(SCIM_CONTENT_TYPE).json(await scim.group(req.params.id));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.put('/scim/v2/Groups/:id', {
        name: 'SCIM Replace Group',
        group: 'SCIM',
        security,
        description: 'Replace a Group - displayName, externalId & members',
        params: Type.Object({
            id: Type.String(),
        }),
        body: scimBody(ScimGroupBody),
        res: ScimGroupResource,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            res.type(SCIM_CONTENT_TYPE).json(await scim.groupCreate(req.body as Static<typeof ScimGroupBody>, req.params.id));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.patch('/scim/v2/Groups/:id', {
        name: 'SCIM Patch Group',
        group: 'SCIM',
        security,
        description: 'Patch a Group - supports add/replace/remove of displayName, externalId & members',
        params: Type.Object({
            id: Type.String(),
        }),
        body: scimBody(ScimPatchBody),
        res: ScimGroupResource,
    }, async (req, res) => {
        try {
            await scim.auth(req);

            res.type(SCIM_CONTENT_TYPE).json(await scim.groupUpdate(req.params.id, ScimControl.groupPatchInput((req.body as Static<typeof ScimPatchBody>).Operations)));
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.delete('/scim/v2/Groups/:id', {
        name: 'SCIM Delete Group',
        group: 'SCIM',
        security,
        description: 'Delete a Group - a stored Group is removed and an Agency Group releases its Agency members',
        params: Type.Object({
            id: Type.String(),
        }),
    }, async (req, res) => {
        try {
            await scim.auth(req);

            await scim.groupDelete(req.params.id);

            res.status(204).end();
        } catch (err) {
            scimRespond(err, res);
        }
    });

    await schema.delete('/scim/v2/Users/:id', {
        name: 'SCIM Delete User',
        group: 'SCIM',
        security,
        description: 'Deprovision a User - the User is disabled, their sessions are revoked and they can no longer log in',
        params: Type.Object({
            id: Type.String(),
        }),
    }, async (req, res) => {
        try {
            await scim.auth(req);

            const profile = await scim.from(req.params.id);

            await scim.deprovision(profile);

            res.status(204).end();
        } catch (err) {
            scimRespond(err, res);
        }
    });
}
