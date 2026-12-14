import { Type } from '@sinclair/typebox';
import { StandardResponse, CoreEventResponse, CoreEntityLink, CoreEntityStyle, CoreEventMission, CoreEntityExternalId, GeoJSONFeatureGeometryPoint } from '../../common/types.js';
import { getTableColumns } from 'drizzle-orm';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth, { AuthUser, AuthResource } from '../../common/auth.js';
import { CoreEntity } from '../../common/schema.js';
import { CoreEvent_Priority } from '../../common/enums.js';
import type ConfigStateless from '../config.js';
import { notifyCoreEvent } from '../lib/core-event.js';
import EntityControl from '../lib/control/entity.js';
import MissionControl from '../lib/control/mission.js';
import { placementResponse } from '../lib/control/board.js';
import { ETLEventAction } from '../../common/etl-events.js';
import { uniqueViolation } from '../lib/pg-error.js';
import * as Default from '../lib/constants.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const eventControl = new EntityControl(config, 'Event');
    const missionControl = new MissionControl(config);
    const resourceConnection = eventControl.resourceConnection.bind(eventControl);
    const isEventCreator = eventControl.isCreator.bind(eventControl);
    const ensureEventAccess = eventControl.ensureAccess.bind(eventControl);

    await schema.get('/core/event', {
        name: 'List Events',
        group: 'CoreEvent',
        security: Auth.security('event:read', { connection: true }),
        description: 'List Core Events',
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'created',
                enum: Object.keys(getTableColumns(CoreEntity)).filter(key => key !== 'kind'),
            }),
            filter: Default.Filter,
            channel: Type.Optional(Type.Union([
                Type.Integer({ minimum: 0 }),
                Type.Array(Type.Integer({ minimum: 0 })),
            ], {
                description: 'Only return Events shared with the given TAK Channel bitpos - can be provided multiple times to match any of the given Channels',
            })),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(CoreEventResponse),
        }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const where = await eventControl.listWhere(auth, req.query);

            const list = await config.models.CoreEntity.augmented_list({
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                where,
            });

            res.json(list);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/core/event/:event', {
        name: 'Get Event',
        group: 'CoreEvent',
        security: Auth.security('event:read', { connection: true }),
        description: 'Get a Core Event',
        params: Type.Object({
            event: Type.String({
                format: 'uuid',
            }),
        }),
        res: CoreEventResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const connection = auth instanceof AuthResource ? await resourceConnection(auth) : null;

            const event = await config.models.CoreEntity.augmented_from(req.params.event);

            await ensureEventAccess(auth, event, connection);

            res.json(event);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/core/event', {
        name: 'Create Event',
        group: 'CoreEvent',
        security: Auth.security('event:create', { connection: true }),
        description: 'Create a new Core Event',
        query: Type.Object({
            mission: Type.Optional(Type.Boolean({
                description: 'Create a Data Sync Mission shared with the Channels of the Event and associate it with the Event - named <year>-<month>-<day>-<Event name> from the UTC start of the Event, with a counter appended if that name is taken',
            })),
        }),
        body: Type.Object({
            name: Default.NameField,
            type: Type.String({
                description: 'MIL-STD-2525E Symbol ID',
            }),
            priority: Type.Enum(CoreEvent_Priority, {
                default: CoreEvent_Priority.NONE,
            }),
            geometry: GeoJSONFeatureGeometryPoint,
            location: Type.String({
                default: '',
                description: 'Human readable location of the Event - ie: an address',
            }),
            remarks: Type.String({
                default: '',
            }),
            started: Type.Optional(Type.String({
                format: 'date-time',
                description: 'Time at which the Event started - defaults to the time of creation',
            })),
            ended: Type.Optional(Type.Union([Type.Null(), Type.String({
                format: 'date-time',
                description: 'Time at which the Event ends - a future time keeps the Event active until then, omit for an open ended Event',
            })])),
            external_id: Type.Optional(CoreEntityExternalId),
            editable: Type.Boolean({
                default: true,
                description: 'Can users other than the creator edit the Event',
            }),
            metadata: Type.Record(Type.String(), Type.Unknown(), {
                default: {},
                description: 'User defined key/value Event metadata',
            }),
            links: Type.Array(CoreEntityLink, {
                default: [],
                description: 'Named URLs associated with the Event',
            }),
            missions: Type.Array(CoreEventMission, {
                default: [],
                description: 'TAK Server Missions associated with the Event',
            }),
            style: Type.Object(CoreEntityStyle.properties, {
                default: {},
                description: 'Point styling for the Event',
            }),
            channels: Type.Optional(Type.Array(Type.Integer({ minimum: 0 }), {
                uniqueItems: true,
                minItems: 1,
                description: 'TAK Server Channels to share the Event with - required for users, a Connection or Layer token may omit it to share the Event with the Channels of its Connection',
            })),
        }),
        res: CoreEventResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const { channels: requested, external_id, ...body } = req.body;

            const connection = auth instanceof AuthResource ? await resourceConnection(auth) : null;

            const channels = await eventControl.createChannels(auth, connection, requested);

            const mission = req.query.mission
                ? await missionControl.createShared(auth, connection, {
                    name: body.name,
                    date: body.started ? new Date(body.started) : new Date(),
                    description: body.remarks,
                    channels,
                })
                : null;

            let id: string;
            try {
                id = await config.models.CoreEntity.createEvent({
                    ...body,
                    missions: mission ? [...body.missions, { name: mission.name, guid: mission.guid }] : body.missions,
                    username: auth instanceof AuthUser ? auth.email : null,
                    connection,
                }, channels, external_id).catch(uniqueViolation('external_id is already used by another Event of the Connection'));
            } catch (err) {
                if (mission) await missionControl.removeShared(auth, connection, mission);
                throw err;
            }

            const created = await config.models.CoreEntity.augmented_from(id);

            notifyCoreEvent(config, ETLEventAction.Create, created);

            res.json(created);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/core/event/:event', {
        name: 'Update Event',
        group: 'CoreEvent',
        security: Auth.security('event:update', { connection: true }),
        description: 'Update properties of a Core Event',
        params: Type.Object({
            event: Type.String({
                format: 'uuid',
            }),
        }),
        body: Type.Object({
            name: Type.Optional(Default.NameField),
            type: Type.Optional(Type.String()),
            missions: Type.Optional(Type.Array(CoreEventMission, {
                description: 'TAK Server Missions associated with the Event - replaces the existing missions array',
            })),
            priority: Type.Optional(Type.Enum(CoreEvent_Priority)),
            geometry: Type.Optional(GeoJSONFeatureGeometryPoint),
            location: Type.Optional(Type.String()),
            remarks: Type.Optional(Type.String()),
            active: Type.Optional(Type.Boolean({
                description: 'Convenience over ended - false ends the Event now, true clears ended',
            })),
            started: Type.Optional(Type.String({
                format: 'date-time',
            })),
            ended: Type.Optional(Type.Union([Type.Null(), Type.String({
                format: 'date-time',
                description: 'Time at which the Event ends - push a future time out to keep the Event active, null leaves it open ended',
            })])),
            external_id: Type.Optional(CoreEntityExternalId),
            editable: Type.Optional(Type.Boolean()),
            metadata: Type.Optional(Type.Record(Type.String(), Type.Unknown(), {
                description: 'User defined key/value Event metadata - replaces the existing metadata object',
            })),
            links: Type.Optional(Type.Array(CoreEntityLink, {
                description: 'Named URLs associated with the Event - replaces the existing links array',
            })),
            style: Type.Optional(Type.Object(CoreEntityStyle.properties, {
                description: 'Point styling for the Event - replaces the existing style object',
            })),
            channels: Type.Optional(Type.Array(Type.Integer({ minimum: 0 }), {
                uniqueItems: true,
                minItems: 1,
                description: 'TAK Server Channels to share the Event with - replaces the existing Channels, an Event must always be shared with at least one',
            })),
        }),
        res: CoreEventResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const connection = auth instanceof AuthResource ? await resourceConnection(auth) : null;

            const event = await config.models.CoreEntity.augmented_from(req.params.event);

            await ensureEventAccess(auth, event, connection);

            const { channels, external_id, ...body } = req.body;

            const changed = Object.keys(body).length > 0 || external_id !== undefined;

            const creator = isEventCreator(auth, event, connection);

            if (channels !== undefined && !creator) {
                throw new Err(403, null, 'Only the Event creator can modify sharing');
            }

            if (body.editable !== undefined && !creator) {
                throw new Err(403, null, 'Only the Event creator can modify the editable flag');
            }

            if (changed && !event.editable && !creator) {
                throw new Err(403, null, 'The Event creator has disabled editing of this Event');
            }

            const shared = await eventControl.fillChannels(auth, connection, event, channels);

            if (changed) {
                const { active, ...columns } = body;

                const ended = eventControl.ended(active, body.ended);

                await config.models.CoreEntity.updateEvent(event, {
                    ...columns,
                    ...(ended === undefined ? {} : { ended }),
                }, external_id).catch(uniqueViolation('external_id is already used by another Event of the Connection'));
            }

            if (shared !== undefined) await config.models.CoreEntity.setChannels(req.params.event, shared);

            const updated = await config.models.CoreEntity.augmented_from(req.params.event);

            if (changed || shared !== undefined) {
                notifyCoreEvent(config, ETLEventAction.Update, updated);
            }

            res.json(updated);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/core/event/:event/mission', {
        name: 'Create Event Mission',
        group: 'CoreEvent',
        security: Auth.security('event:update', { connection: true }),
        description: 'Create a Data Sync Mission from the name, remarks & Channels of a Core Event and associate it with the Event - named <year>-<month>-<day>-<Event name> from the UTC start of the Event, with a counter appended if that name is taken',
        params: Type.Object({
            event: Type.String({
                format: 'uuid',
            }),
        }),
        res: Type.Composite([CoreEventMission, Type.Object({
            token: Type.Optional(Type.String({ description: 'Mission token of the creator' })),
        })]),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const connection = auth instanceof AuthResource ? await resourceConnection(auth) : null;

            const event = await config.models.CoreEntity.augmented_from(req.params.event);

            await eventControl.ensureEditable(auth, event, connection);

            const mission = await missionControl.createShared(auth, connection, {
                name: event.name,
                date: new Date(event.started),
                description: event.remarks,
                channels: event.channels.map(channel => Number(channel)),
            });

            try {
                await config.models.CoreEntity.updateEvent(event, {
                    missions: [...event.missions, { name: mission.name, guid: mission.guid }],
                });
            } catch (err) {
                await missionControl.removeShared(auth, connection, mission);
                throw err;
            }

            notifyCoreEvent(config, ETLEventAction.Update, await config.models.CoreEntity.augmented_from(req.params.event));

            res.json({ name: mission.name, guid: mission.guid, token: mission.token });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/core/event/:event', {
        name: 'Delete Event',
        group: 'CoreEvent',
        description: 'Delete a Core Event',
        params: Type.Object({
            event: Type.String({
                format: 'uuid',
            }),
        }),
        res: StandardResponse,
        security: Auth.security('event:delete', { connection: true }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const connection = auth instanceof AuthResource ? await resourceConnection(auth) : null;

            const event = await config.models.CoreEntity.augmented_from(req.params.event);

            if (!isEventCreator(auth, event, connection)) {
                throw new Err(403, null, 'Only the Event creator can delete this Event');
            }

            // Deleting the Event cascades its Board placements, which subscribers see as removals
            const placements = await config.models.CoreEventBoardEvent.placements(req.params.event);

            await config.models.CoreEntity.delete(req.params.event);

            config.etlEvents.event(ETLEventAction.Delete, event).catch((err) => {
                console.error(`not ok - failed to deliver delete ETL Event for Core Event ${event.id}:`, err);
            });

            for (const { placement, channel } of placements) {
                config.etlEvents.boardEvent(ETLEventAction.Delete, channel, placementResponse(placement, event)).catch((err) => {
                    console.error(`not ok - failed to deliver delete ETL Event for Placement ${placement.id}:`, err);
                });
            }

            res.json({ status: 200, message: 'Core Event Deleted' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
