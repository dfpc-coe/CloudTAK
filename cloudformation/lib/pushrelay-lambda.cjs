// CommonJS as inline Lambda code is deployed as index.js without a package.json
/* eslint-disable n/no-missing-require -- provided by the Lambda runtime */
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { DynamoDBClient, GetItemCommand } = require('@aws-sdk/client-dynamodb');
/* eslint-enable n/no-missing-require */
const crypto = require('node:crypto');

const secrets = new SecretsManagerClient({});
const dynamo = new DynamoDBClient({});
const GOOGLE = 'https://oauth2.googleapis.com/token';

let account;
let access;
let expiry = 0;

const reply = (statusCode, body) => ({ statusCode, body: JSON.stringify(body) });
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

// Servers present `<id>.<secret>`, the table holds the SHA-256 of the secret
async function server(header) {
    const [id, secret] = String(header || '').replace(/^Bearer /, '').split('.');
    if (!id || !secret) return;

    const { Item } = await dynamo.send(new GetItemCommand({
        TableName: process.env.SERVER_TABLE,
        Key: { id: { S: id } }
    }));
    if (!Item?.hash || Item.disabled?.BOOL) return;

    const hash = crypto.createHash('sha256').update(secret).digest();
    const known = Buffer.from(Item.hash.S, 'hex');
    if (known.length === hash.length && crypto.timingSafeEqual(known, hash)) return id;
}

async function token() {
    const now = Math.floor(Date.now() / 1000);
    if (access && now < expiry - 60) return access;

    if (!account) {
        const res = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.FIREBASE_SECRET }));
        account = JSON.parse(res.SecretString);
    }

    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
        iss: account.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: GOOGLE,
        iat: now,
        exp: now + 3600
    })}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), account.private_key).toString('base64url');

    const res = await fetch(GOOGLE, {
        method: 'POST',
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: `${unsigned}.${signature}`
        }),
        signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) throw new Error(`OAuth failed: ${res.status}`);

    const body = await res.json();
    access = body.access_token;
    expiry = now + (body.expires_in || 3600);
    return access;
}

exports.handler = async (event) => {
    const id = await server(event.headers?.authorization);
    if (!id) return reply(401, { message: 'Unknown Server' });

    let msg;
    try {
        msg = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body);
    } catch {
        return reply(400, { message: 'Invalid JSON' });
    }

    if (!msg || !text(msg.token, 4096) || !text(msg.title, 200) || !text(msg.body, 1000)) {
        return reply(400, { message: 'token, title & body are required' });
    }

    const critical = msg.priority === 'critical';
    const data = { priority: critical ? 'critical' : 'routine' };
    if (text(msg.url, 2000)) data.url = msg.url;

    const aps = critical
        ? { 'interruption-level': 'critical', 'sound': { critical: 1, name: 'default', volume: 1 } }
        : { 'interruption-level': 'active', 'sound': 'default' };
    if (text(msg.thread, 200)) aps['thread-id'] = msg.thread;

    const bearer = await token();

    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${bearer}` },
        body: JSON.stringify({ message: {
            token: msg.token,
            notification: { title: msg.title, body: msg.body },
            data,
            android: {
                priority: 'HIGH',
                notification: { channel_id: critical ? 'cloudtak_critical' : 'cloudtak_default', default_sound: true }
            },
            apns: {
                headers: { 'apns-push-type': 'alert', 'apns-priority': critical ? '10' : '5' },
                payload: { aps }
            }
        } }),
        signal: AbortSignal.timeout(10000)
    });

    if (res.status === 401) access = undefined;

    const err = res.ok ? '' : await res.text();
    const status = res.ok ? 'sent' : err.includes('UNREGISTERED') ? 'unregistered' : 'failed';

    console.log(JSON.stringify({ server: id, status, code: res.status, err }));

    if (status === 'failed') return reply(502, { message: 'Push provider rejected the notification' });

    return reply(200, { status });
};
