import { Static, Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import { Feature } from '@tak-ps/node-cot';
import { HistoryOptions, SA_MAX_WINDOW_SECONDS } from '@tak-ps/node-tak/lib/api/query';
import Auth from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import { ExportInput } from '@tak-ps/node-tak/lib/api/export';
import { authenticatedProfile } from '../../common/control/profile.js';
import TAKServerControl from '../../common/control/takserver.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const takserver = new TAKServerControl(config);
    await schema.post('/marti/export', {
        name: 'KML Export',
        group: 'MartiExport',
        description: 'Helper API to export Timeseries KML data from TAK',
        query: Type.Object({
            download: Type.Optional(Type.Boolean()),
        }),
        body: ExportInput,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const auth = config.serverCert();
            const api = await takserver.withAuth(auth);

            const exp = await api.Export.export(req.body);

            if (req.query.download) {
                res.setHeader('Content-Disposition', `attachment; filename="export.${req.body.format}"`);
            }

            exp.pipe(res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/marti/cot', {
        name: 'COT Events',
        group: 'MartiCOTQuery',
        description: 'Helper API to list every COT event visible to the user within a time window of at most 24 hours, optionally restricted to a bounding box',
        query: Type.Object({
            start: Type.Optional(Type.String({ description: 'ISO 8601 start of the window. Defaults to `end` minus `secago`' })),
            end: Type.Optional(Type.String({ description: 'ISO 8601 end of the window. Defaults to now' })),
            secago: Type.Optional(Type.Integer({
                minimum: 1,
                maximum: SA_MAX_WINDOW_SECONDS,
                description: 'Window length in seconds, counted back from `end`. Default is 3600 when `start` is omitted',
            })),
            bbox: Type.Optional(Type.String({
                description: 'Restrict to events within `minLon,minLat,maxLon,maxLat`',
            })),
            filtered: Type.Boolean({
                default: true,
                description: 'TAK Server default (true) only returns a-f, a-n, a-u, a-h & b-m-r events plus chat; false returns every stored event',
            }),
        }),
        res: Type.Object({
            type: Type.String(),
            features: Type.Array(Feature.Feature),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await authenticatedProfile(config, user.email);
            const api = await takserver.withAuth(profile.auth);

            let bbox: [number, number, number, number] | undefined;
            if (req.query.bbox !== undefined) {
                const parts = req.query.bbox.split(',').map(part => Number(part.trim()));

                if (parts.length !== 4 || parts.some(part => !Number.isFinite(part))) {
                    throw new Err(400, null, 'bbox must be minLon,minLat,maxLon,maxLat');
                }

                if (parts[0] > parts[2] || parts[1] > parts[3]) throw new Err(400, null, 'bbox min must not exceed max');

                bbox = [parts[0], parts[1], parts[2], parts[3]];
            }

            const features = await api.Query.saFeats({
                start: req.query.start,
                end: req.query.end,
                secago: req.query.secago,
                bbox,
                filtered: req.query.filtered,
            });

            res.json({
                type: 'FeatureCollection',
                features,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/marti/cot/:uid', {
        name: 'COT Latest',
        group: 'MartiCOTQuery',
        description: 'Helper API to get latest COT by UID',
        params: Type.Object({
            uid: Type.String(),
        }),
        res: Feature.Feature,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await authenticatedProfile(config, user.email);
            const api = await takserver.withAuth(profile.auth);

            const feat = await api.Query.singleFeat(req.params.uid);

            res.json(feat);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/marti/cot/:uid/all', {
        name: 'COT History',
        group: 'MartiCOTQuery',
        description: 'Helper API to list COT history',
        params: Type.Object({
            uid: Type.String(),
        }),
        query: Type.Composite([
            Type.Object({
                track: Type.Boolean({
                    description: 'By default each historic point will be its own feature, if true this will attempt to join all points into a single Feature Collection at the cost of temporal attributes',
                    default: true,
                }),
            }),
            HistoryOptions,
        ]),
        res: Type.Object({
            type: Type.String(),
            features: Type.Array(Feature.Feature),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await authenticatedProfile(config, user.email);
            const api = await takserver.withAuth(profile.auth);

            const feats = await api.Query.historyFeats(req.params.uid, {
                start: req.query.start,
                end: req.query.end,
                secago: req.query.secago,
            });

            let features: Array<Static<typeof Feature.Feature>> = [];

            if (req.query.track) {
                let composite: Static<typeof Feature.Feature> | undefined = undefined;

                // Marti returns events newest-first; reverse so the LineString
                // coordinates run oldest → newest (chronological order).
                for (const feat of feats.reverse()) {
                    if (feat.geometry.type !== 'Point') {
                        features.push(feat);
                    } else if (composite === undefined) {
                        composite = feat;
                        composite.id = `${composite.id}-track`;
                        composite.geometry = {
                            type: 'LineString',
                            // @ts-expect-error Need to be more explicit with Geometry Defs to lock point to number[]
                            coordinates: [composite.geometry.coordinates],
                        };
                    } else if (feat.geometry.coordinates[0] !== 0 && feat.geometry.coordinates[1]) {
                        const coords = composite.geometry.coordinates as number[][];
                        const prev = coords[coords.length - 1];
                        const next = feat.geometry.coordinates as number[];
                        if (prev[0] === next[0] && prev[1] === next[1] && prev[2] === next[2]) continue;
                        // @ts-expect-error Need to be more explicit with Geometry Defs to lock point to number[]
                        composite.geometry.coordinates.push(feat.geometry.coordinates);
                    }
                }

                if (composite) features.push(composite);
            } else {
                features = feats;
            }

            res.json({
                type: 'FeatureCollection',
                features,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
