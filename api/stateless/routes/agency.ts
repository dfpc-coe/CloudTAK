import { Type } from '@sinclair/typebox';
import type ConfigStateless from '../config.js';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import * as Default from '../lib/constants.js';
import ProfileControl from '../../common/control/profile.js';

export const AgencyResponse = Type.Object({
    id: Type.Integer(),
    name: Type.String(),
});

export default async function router(schema: Schema, config: ConfigStateless) {
    const profileControl = new ProfileControl(config);

    await schema.get('/agency', {
        name: 'Get Agencies',
        group: 'Agency',
        description: 'Return a list Agencies',
        query: Type.Object({
            filter: Default.Filter,
        }),
        res: Type.Object({
            total: Type.Integer(),
            config: Type.Object({
                enabled: Type.Boolean(),
            }),
            items: Type.Array(AgencyResponse),
        }),

        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await profileControl.from(user, user.email);

            const cotak = config.user?.get('cotak');

            if (!cotak || !cotak.configured) {
                res.json({
                    total: 0,
                    config: {
                        enabled: false,
                    },
                    items: [],
                });
            } else if (!profile.id) {
                throw new Err(400, null, 'External ID must be set on profile');
            } else {
                const list = await cotak.agencies(profile.id, req.query.filter);

                res.json({
                    ...list,
                    config: {
                        enabled: true,
                    },
                });
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/agency/:agencyid', {
        name: 'Get Agency',
        group: 'Agency',
        description: 'Return a single agency by id',
        params: Type.Object({
            agencyid: Type.Integer(),
        }),
        res: AgencyResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await profileControl.from(user, user.email);

            const cotak = config.user?.get('cotak');

            if (!cotak || !cotak.configured) {
                throw new Err(404, null, 'External API not configured');
            }

            if (!profile.id) throw new Err(400, null, 'External ID must be set on profile');
            const agency = await cotak.agency(profile.id, req.params.agencyid);

            res.json(agency);
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
