import { Type } from '@sinclair/typebox';
import Err from '@openaddresses/batch-error';
import Schema from '@openaddresses/batch-schema';
import { StandardResponse } from '../../common/types.js';
import type ConfigStateful from '../config.js';

export default async function router(schema: Schema, config: ConfigStateful) {
    await schema.post('/group/sync', {
        name: 'Sync Groups',
        group: 'HubGroup',
        description: 'Start a sync of the TAK Server Groups rather than waiting for the next scheduled sync',
        body: Type.Object({}),
        res: StandardResponse,
    }, async (req, res) => {
        try {
            config.hub.groupSync().catch((err) => {
                console.error('not ok - failed to sync TAK Server Groups:', err);
            });

            res.json({ status: 200, message: 'Groups Sync Started' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
