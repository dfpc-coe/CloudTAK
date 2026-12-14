import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { ContactResponse } from '../../common/types.js';
import { ContactDirection } from '../../common/enums.js';
import type ConfigStateless from '../config.js';
import ContactControl from '../lib/control/contact.js';
import * as Default from '../lib/constants.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const contactControl = new ContactControl(config);

    await schema.get('/contact', {
        name: 'List Contacts',
        group: 'Contact',
        security: Auth.security(),
        description: 'List the users that are members of TAK Channels the requester is also a member of, whether or not they are online',
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.Union([Type.Literal('name'), Type.Literal('username')], {
                default: 'name',
            }),
            filter: Default.Filter,
            channel: Type.Union([
                Type.Integer({ minimum: 0 }),
                Type.Array(Type.Integer({ minimum: 0 }), { minItems: 1 }),
            ], {
                description: 'TAK Channel bitpos to list the members of - can be provided multiple times to list the members of any of the given Channels',
            }),
            direction: Type.Enum(ContactDirection, {
                default: ContactDirection.READ,
                description: 'Only return members that can read from, write to, or do either with the Channel',
            }),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(ContactResponse),
        }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const channels = Array.isArray(req.query.channel) ? req.query.channel : [req.query.channel];
            await contactControl.ensureMember(user.email, channels);

            res.json(await contactControl.list({
                channels,
                direction: req.query.direction,
                filter: req.query.filter,
                sort: req.query.sort,
                order: req.query.order,
                limit: req.query.limit,
                page: req.query.page,
            }));
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
