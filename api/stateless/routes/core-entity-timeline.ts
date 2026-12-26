import { Type } from '@sinclair/typebox';
import { StandardResponse, CoreEntityTimelineResponse, CoreEntityTimelineCounts, CoreEntityTimelineInput, CoreEntityTimelinePatch } from '../../common/types.js';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { CoreEntityTimeline } from '../../common/schema.js';
import { CoreEntityTimeline_Type } from '../../common/enums.js';
import type ConfigStateless from '../config.js';
import TimelineControl from '../lib/control/timeline.js';
import * as Default from '../lib/constants.js';

/**
 * Timeline entries of a Core Entity - a dated narrative of comments, CAD unit
 * updates, status changes, etc. on an Event or Device
 */
export default async function router(schema: Schema, config: ConfigStateless) {
    const timelineControl = new TimelineControl(config);

    const EntityParam = Type.Object({
        entity: Type.String({ format: 'uuid' }),
    });

    const EntryParam = Type.Object({
        entity: Type.String({ format: 'uuid' }),
        entry: Type.String({ format: 'uuid' }),
    });

    await schema.get('/core/entity/:entity/timeline', {
        name: 'List Timeline',
        group: 'CoreEntityTimeline',
        security: Auth.security('timeline:read', { connection: true }),
        description: 'List the Timeline entries of a Core Entity - tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntityParam,
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'occurred',
                enum: Object.keys(CoreEntityTimeline),
            }),
            filter: Default.Filter,
            type: Type.Optional(Type.Enum(CoreEntityTimeline_Type, {
                description: 'Only return entries of the given type',
            })),
        }),
        res: Type.Object({
            total: Type.Integer(),
            counts: CoreEntityTimelineCounts,
            items: Type.Array(CoreEntityTimelineResponse),
        }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await timelineControl.ensureAccess(auth, req.params.entity);

            res.json(await timelineControl.list(req.params.entity, {
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                filter: req.query.filter,
                type: req.query.type,
            }));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/core/entity/:entity/timeline/:entry', {
        name: 'Get Timeline Entry',
        group: 'CoreEntityTimeline',
        security: Auth.security('timeline:read', { connection: true }),
        description: 'Get a Timeline entry of a Core Entity - tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntryParam,
        res: CoreEntityTimelineResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await timelineControl.ensureAccess(auth, req.params.entity);

            res.json(await timelineControl.from(req.params.entity, req.params.entry));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/core/entity/:entity/timeline', {
        name: 'Create Timeline Entry',
        group: 'CoreEntityTimeline',
        security: Auth.security('timeline:create', { connection: true }),
        description: 'Add a Timeline entry to a Core Entity - tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntityParam,
        body: CoreEntityTimelineInput,
        res: CoreEntityTimelineResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const editor = await timelineControl.editor(auth, req.params.entity);

            res.json(await timelineControl.create(editor, req.params.entity, req.body));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.put('/core/entity/:entity/timeline', {
        name: 'Upsert Timeline Entries',
        group: 'CoreEntityTimeline',
        security: Auth.security('timeline:create', { connection: true }),
        description: 'Add many Timeline entries to a Core Entity in one call - entries with an external_id already present on the Entity are updated in place. Tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntityParam,
        body: Type.Object({
            entries: Type.Array(CoreEntityTimelineInput, { minItems: 1, maxItems: 1000 }),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(CoreEntityTimelineResponse),
        }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const editor = await timelineControl.editor(auth, req.params.entity);

            const items = await timelineControl.upsert(editor, req.params.entity, req.body.entries);

            res.json({ total: items.length, items });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/core/entity/:entity/timeline/:entry', {
        name: 'Update Timeline Entry',
        group: 'CoreEntityTimeline',
        security: Auth.security('timeline:update', { connection: true }),
        description: 'Update a Timeline entry of a Core Entity - tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntryParam,
        body: CoreEntityTimelinePatch,
        res: CoreEntityTimelineResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const editor = await timelineControl.editor(auth, req.params.entity);

            await timelineControl.ensureAuthor(editor, req.params.entity, req.params.entry);

            res.json(await timelineControl.update(req.params.entry, req.body));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/core/entity/:entity/timeline/:entry', {
        name: 'Delete Timeline Entry',
        group: 'CoreEntityTimeline',
        security: Auth.security('timeline:delete', { connection: true }),
        description: 'Remove a Timeline entry from a Core Entity - tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntryParam,
        res: StandardResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const editor = await timelineControl.editor(auth, req.params.entity);

            await timelineControl.ensureAuthor(editor, req.params.entity, req.params.entry);

            await timelineControl.delete(req.params.entry);

            res.json({ status: 200, message: 'Timeline Entry Deleted' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
