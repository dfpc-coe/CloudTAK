import { Type } from '@sinclair/typebox';
import Err from '@openaddresses/batch-error';
import Schema from '@openaddresses/batch-schema';
import { StandardResponse } from '../../common/types.js';
import type ConfigStateful from '../config.js';

export default async function router(schema: Schema, config: ConfigStateful) {
    await schema.post('/group/sync', {
        name: 'Sync Groups',
        group: 'HubGroup',
        description: 'Sync the TAK Server Groups immediately rather than waiting for the next scheduled sync',
        body: Type.Object({}),
        res: StandardResponse,
    }, async (req, res) => {
        try {
            await config.hub.groupSync();

            res.json({ status: 200, message: 'Groups Synced' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
