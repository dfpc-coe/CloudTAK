import { Type, Static } from '@sinclair/typebox';
import {
    StandardResponse,
    CoreFormResponse as CoreFormResponseType,
    CoreFormResponseResponse,
    CoreEventFormResponse,
} from '../../common/types.js';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { CoreFormResponse } from '../../common/schema.js';
import type ConfigStateless from '../config.js';
import FormControl from '../lib/control/form.js';
import * as Default from '../lib/constants.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const formControl = new FormControl(config);

    await schema.get('/core/event/:event/response', {
        name: 'List Event Responses',
        group: 'CoreFormResponse',
        description: 'List the Form Responses linked to a Core Event, along with the Form each was submitted against',
        params: Type.Object({
            event: Type.String({
                format: 'uuid',
            }),
        }),
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'created',
                enum: Object.keys(CoreFormResponse),
            }),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(CoreEventFormResponse),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const event = await formControl.eventControl.from(user, req.params.event, null);

            const list = await config.models.CoreFormResponse.filtered({
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                event: event.id,
            });

            const forms = new Map<string, Static<typeof CoreFormResponseType>>();
            for (const form of await config.models.CoreForm.augmented_in([...new Set(list.items.map(r => r.form))])) {
                forms.set(form.id, form);
            }

            const items: Array<Static<typeof CoreEventFormResponse>> = [];
            for (const response of list.items) {
                const form = forms.get(response.form);

                // A deleted Form cascades its Responses away - a missing Form
                // here would be a torn read, not a real Response
                if (!form) continue;

                items.push({
                    id: response.id,
                    created: response.created,
                    updated: response.updated,
                    username: response.username,
                    response: response.response,
                    form,
                });
            }

            res.json({
                total: items.length,
                items,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/core/form/:form/response', {
        name: 'List Responses',
        group: 'CoreFormResponse',
        description: 'List the Responses submitted against a Core Form',
        params: Type.Object({
            form: Type.String({
                format: 'uuid',
            }),
        }),
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'created',
                enum: Object.keys(CoreFormResponse),
            }),
            event: Type.Optional(Type.String({
                format: 'uuid',
                description: 'Only return Responses linked to the given Core Event',
            })),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(CoreFormResponseResponse),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const form = await formControl.from(user, req.params.form);

            const list = await config.models.CoreFormResponse.filtered({
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                form: form.id,
                event: req.query.event,
            });

            res.json(list);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/core/form/:form/response', {
        name: 'Submit Response',
        group: 'CoreFormResponse',
        description: 'Submit a Response against a Core Form - the Response data is validated against the Form schema',
        params: Type.Object({
            form: Type.String({
                format: 'uuid',
            }),
        }),
        body: Type.Object({
            response: Type.Record(Type.String(), Type.Unknown(), {
                description: 'Submitted data - validated against the Form schema',
            }),
            events: Type.Array(Type.String({ format: 'uuid' }), {
                uniqueItems: true,
                default: [],
                description: 'Core Events to link the Response to',
            }),
        }),
        res: CoreFormResponseResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const form = await formControl.fromUnchecked(req.params.form);

            await formControl.ensureSubmittable(user, form, await formControl.editableEvents(user, req.body.events));

            formControl.validateResponse(form, req.body.response);

            const response = await config.models.CoreFormResponse.generate({
                form: form.id,
                username: user.email,
                response: req.body.response,
            });

            await config.models.CoreFormResponse.setEvents(response.id, req.body.events);

            res.json(await formControl.responseFromUnchecked(response.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/core/form/:form/response/:response', {
        name: 'Get Response',
        group: 'CoreFormResponse',
        description: 'Get a single Response submitted against a Core Form',
        params: Type.Object({
            form: Type.String({
                format: 'uuid',
            }),
            response: Type.String({
                format: 'uuid',
            }),
        }),
        res: CoreFormResponseResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const { response } = await formControl.responseAccess(user, req.params.form, req.params.response);

            res.json(response);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/core/form/:form/response/:response', {
        name: 'Update Response',
        group: 'CoreFormResponse',
        description: 'Update a Response submitted against a Core Form - updated Response data is validated against the Form schema',
        params: Type.Object({
            form: Type.String({
                format: 'uuid',
            }),
            response: Type.String({
                format: 'uuid',
            }),
        }),
        body: Type.Object({
            response: Type.Optional(Type.Record(Type.String(), Type.Unknown(), {
                description: 'Submitted data - validated against the Form schema and replaces the existing Response data',
            })),
            events: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), {
                uniqueItems: true,
                description: 'Core Events to link the Response to - replaces the existing links',
            })),
        }),
        res: CoreFormResponseResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const { form, response } = await formControl.responseAccess(user, req.params.form, req.params.response);

            if (!formControl.canEditResponse(user, form, response)) {
                throw new Err(403, null, 'Only the Response submitter or the Form author can update this Response');
            }

            if (req.body.events !== undefined) {
                const added = req.body.events.filter(event => !response.events.includes(event));

                if (added.length) {
                    await formControl.ensureSubmittable(user, form, await formControl.editableEvents(user, added));
                }
            }

            if (req.body.response !== undefined) {
                formControl.validateResponse(form, req.body.response);

                await config.models.CoreFormResponse.update(response.id, {
                    response: req.body.response,
                });
            }

            if (req.body.events !== undefined) {
                await config.models.CoreFormResponse.setEvents(response.id, req.body.events);
            }

            res.json(await formControl.responseFromUnchecked(response.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/core/form/:form/response/:response', {
        name: 'Delete Response',
        group: 'CoreFormResponse',
        description: 'Delete a Response submitted against a Core Form',
        params: Type.Object({
            form: Type.String({
                format: 'uuid',
            }),
            response: Type.String({
                format: 'uuid',
            }),
        }),
        res: StandardResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const { form, response } = await formControl.responseAccess(user, req.params.form, req.params.response);

            if (!formControl.canEditResponse(user, form, response)) {
                throw new Err(403, null, 'Only the Response submitter or the Form author can delete this Response');
            }

            await config.models.CoreFormResponse.delete(response.id);

            res.json({ status: 200, message: 'Form Response Deleted' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
