import { version } from '../../../common/version.js';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import history, { Context } from 'connect-history-api-fallback';
import morgan from 'morgan';
import Schema from '@openaddresses/batch-schema';
import '../../../common/error.js';
import { StandardResponse } from '../../../common/types.js';
import { identityOf, securityHandlers, SECURITY_SCHEMES } from '../../../common/auth.js';
import { redactURL } from '../../../common/log.js';
import type Config from '../../../common/config.js';

export async function buildSchema(config: Config) {
    morgan.token('remote-user', req => identityOf(req));
    morgan.token('url', (req: express.Request) => redactURL(req.originalUrl || req.url || ''));
    morgan.token('referrer', (req: express.Request) => {
        const referrer = req.headers.referer || req.headers.referrer;
        return referrer ? redactURL(String(referrer)) : undefined;
    });

    const schema = new Schema(express.Router(), {
        prefix: '/api',
        logging: {
            skip: function (req, res) {
                return res.statusCode <= 399 && res.statusCode >= 200;
            },
        },
        limit: 50,
        error: {
            400: StandardResponse,
            401: StandardResponse,
            403: StandardResponse,
            404: StandardResponse,
            500: StandardResponse,
        },
        openapi: {
            info: {
                title: 'CloudTAK API',
                version,
            },
            components: {
                securitySchemes: SECURITY_SCHEMES,
            },
        },
        securityHandlers: securityHandlers(config),
        lazy: true,
    });

    await schema.load(
        new URL('../../routes/', import.meta.url),
        config,
        {
            silent: !!config.silent,
        },
    );

    return schema;
}

export default async function buildApi(config: Config): Promise<express.Application> {
    const app = express();

    // Resolve the client address from X-Forwarded-For set by nginx and any private load balancer
    app.set('trust proxy', 'loopback, linklocal, uniquelocal');

    const schema = await buildSchema(config);

    app.disable('x-powered-by');
    app.use(cors({
        origin: (origin, callback) => {
            if (!origin || origin === 'null') {
                callback(null, true);
            } else {
                callback(null, origin);
            }
        },
        exposedHeaders: [
            'Content-Disposition',
        ],
        allowedHeaders: [
            'Content-Type',
            'Content-Length',
            'User-Agent',
            'Authorization',
            'MissionAuthorization',
            'x-requested-with',
        ],
        credentials: true,
        // Browsers cache a preflight answer for only 5 seconds unless told otherwise, so every request
        // with an Authorization header costs an extra round trip. Chromium caps this at 2 hours
        maxAge: 7200,
    }));

    app.get('/api', (req, res) => {
        res.json({
            version,
        });
    });

    app.use('/api/scim', express.json({ type: 'application/scim+json', limit: '50mb' }));
    app.use('/api', schema.router);

    app.use(history({
        rewrites: [{
            from: /.*\/js\/.*$/,
            to(context: Context) {
                if (!context.parsedUrl.pathname) context.parsedUrl.pathname = '';
                return context.parsedUrl.pathname.replace(/.*\/js\//, '/js/');
            },
        }, {
            from: /.*$/,
            to(context: Context) {
                if (!context.parsedUrl.pathname) context.parsedUrl.pathname = '';
                if (!context.parsedUrl.path) context.parsedUrl.path = '';
                const parse = path.parse(context.parsedUrl.path);
                if (parse.ext) {
                    return context.parsedUrl.pathname;
                } else {
                    return '/';
                }
            },
        }],
    }));

    app.use(express.static('../app/dist'));

    return app;
}
