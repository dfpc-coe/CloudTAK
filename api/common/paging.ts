import { generate, generateSecret as _generateSecret, verify } from 'otplib';
import jwt from 'jsonwebtoken';
import { ProfilePaging_Type } from './enums.js';
import type Config from './config.js';

/**
 * Generate a new random TOTP secret (base32, 20-byte entropy).
 */
export async function generateSecret(): Promise<string> {
    return _generateSecret({ length: 20 });
}

/**
 * Generate the current TOTP code from a seed.
 * The code changes every 30 seconds (RFC 6238 default).
 */
export async function generateCode(seed: string): Promise<string> {
    return await generate({ secret: seed });
}

/**
 * Verify a 6-digit TOTP code against a seed.
 * Allows a ±1 window (one previous/next period) to account for clock skew.
 */
export async function verifyCode(code: string, seed: string): Promise<boolean> {
    const result = await verify({ token: code, secret: seed, epochTolerance: 30 });
    return result.valid;
}

// CRITICAL bypasses Do Not Disturb (iOS via the APNs critical alert flag,
// which requires the `com.apple.developer.usernotifications.critical-alerts`
// entitlement; Android via the `cloudtak_critical` channel). ROUTINE respects it.
export enum PagingPriority {
    ROUTINE = 'routine',
    CRITICAL = 'critical',
}

export type PushNotification = {
    title: string;
    body: string;
    url?: string;
    priority?: PagingPriority;
    // Notifications sharing a thread are grouped together on iOS
    thread?: string;
};

export type PushResult = 'sent' | 'unregistered' | 'unconfigured';

type ServiceAccount = {
    project_id: string;
    client_email: string;
    private_key: string;
};

// Firebase Cloud Messaging HTTP v1 client, authenticating with the service
// account in Admin Config (`notification::push::firebase::*`) via the OAuth2
// JWT-bearer grant.
class FCM {
    static #accessToken: string | null = null;
    static #accessExpiry = 0;
    // Credentials the cached token was minted for, so it re-mints on rotation
    static #accessFingerprint: string | null = null;

    // Read fresh each call so admin config changes take effect immediately.
    static async account(config: Config): Promise<ServiceAccount | null> {
        const settings = await config.models.Setting.typedKeys([
            'notification::enabled',
            'notification::push::enabled',
            'notification::push::service',
            'notification::push::firebase::project_id',
            'notification::push::firebase::client_email',
            'notification::push::firebase::private_key',
        ]);

        if (settings['notification::enabled'] !== true) return null;
        if (settings['notification::push::enabled'] !== true) return null;
        if (settings['notification::push::service'] !== 'firebase') return null;

        const project_id = (settings['notification::push::firebase::project_id'] || '').trim();
        const client_email = (settings['notification::push::firebase::client_email'] || '').trim();
        let private_key = settings['notification::push::firebase::private_key'] || '';

        if (!project_id || !client_email || !private_key) return null;

        // Normalize literal "\n" escapes (as pasted from the JSON key) to real newlines
        private_key = private_key.replace(/\\n/g, '\n');

        return { project_id, client_email, private_key };
    }

    static async configured(config: Config): Promise<boolean> {
        return (await this.account(config)) !== null;
    }

    static async token(account: ServiceAccount): Promise<string> {
        const fingerprint = `${account.client_email}\0${account.private_key}`;

        const now = Math.floor(Date.now() / 1000);
        if (this.#accessToken && this.#accessFingerprint === fingerprint && now < this.#accessExpiry - 60) {
            return this.#accessToken;
        }

        const assertion = jwt.sign({
            iss: account.client_email,
            scope: 'https://www.googleapis.com/auth/firebase.messaging',
            aud: 'https://oauth2.googleapis.com/token',
            iat: now,
            exp: now + 3600,
        }, account.private_key, { algorithm: 'RS256' });

        const res = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                assertion,
            }),
        });

        if (!res.ok) {
            throw new Error(`FCM OAuth token request failed: ${res.status} ${await res.text()}`);
        }

        const body = await res.json() as { access_token: string; expires_in: number };

        this.#accessToken = body.access_token;
        this.#accessExpiry = now + (body.expires_in || 3600);
        this.#accessFingerprint = fingerprint;

        return this.#accessToken;
    }

    // Returns 'unregistered' when FCM reports the device token is stale so
    // callers can prune it.
    static async send(account: ServiceAccount, deviceToken: string, notification: PushNotification): Promise<PushResult> {
        const critical = notification.priority === PagingPriority.CRITICAL;

        const message = {
            token: deviceToken,
            notification: {
                title: notification.title,
                body: notification.body,
            },
            data: {
                priority: notification.priority || PagingPriority.ROUTINE,
                ...(notification.url ? { url: notification.url } : {}),
            },
            android: {
                priority: 'HIGH',
                // Pushes are short text notifications, so they are safe to deliver over a bandwidth-constrained
                // or restricted satellite network. Without these flags Android holds them until the device is
                // back on an unconstrained network
                bandwidth_constrained_ok: true,
                restricted_satellite_ok: true,
                notification: {
                    channel_id: critical ? 'cloudtak_critical' : 'cloudtak_default',
                    default_sound: true,
                },
            },
            apns: {
                headers: {
                    'apns-push-type': 'alert',
                    'apns-priority': critical ? '10' : '5',
                },
                payload: {
                    aps: {
                        ...(notification.thread ? { 'thread-id': notification.thread } : {}),
                        ...(critical
                            ? {
                                    'interruption-level': 'critical',
                                    'sound': {
                                        critical: 1,
                                        name: 'default',
                                        volume: 1.0,
                                    },
                                }
                            : {
                                    'interruption-level': 'active',
                                    'sound': 'default',
                                }),
                    },
                },
            },
        };

        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${await this.token(account)}`,
            },
            body: JSON.stringify({ message }),
        });

        if (res.ok) return 'sent';

        const text = await res.text();

        if (res.status === 404 || text.includes('UNREGISTERED')) {
            return 'unregistered';
        }

        throw new Error(`FCM send failed: ${res.status} ${text}`);
    }
}

export async function pushConfigured(config: Config): Promise<boolean> {
    return await FCM.configured(config);
}

export async function sendPushToToken(config: Config, deviceToken: string, notification: PushNotification): Promise<PushResult> {
    const account = await FCM.account(config);
    if (!account) return 'unconfigured';
    return await FCM.send(account, deviceToken, notification);
}

// Push every device a user is logged in on, forgetting stale device tokens.
// Best-effort: failures are logged, never thrown.
export async function sendPush(
    config: Config,
    username: string,
    notification: PushNotification,
): Promise<void> {
    const account = await FCM.account(config);
    if (!account) return;

    try {
        const tokens = await config.models.ProfileSession.pushTokens(username);

        await Promise.allSettled(tokens.map(async (token) => {
            try {
                const result = await FCM.send(account, token, notification);

                if (result === 'unregistered') {
                    await config.models.ProfileSession.clearPush(token);
                }
            } catch (err) {
                console.error(`Error: Failed to send push notification to ${username}:`, err instanceof Error ? err.message : String(err));
            }
        }));
    } catch (err) {
        console.error(`Error: Failed to send push notifications to ${username}:`, err instanceof Error ? err.message : String(err));
    }
}

/**
 * Send a verification code to a paging source. Providers (AWS SNS, SES)
 * can be wired in later by replacing the stub implementations below.
 */
export async function sendCode(
    type: ProfilePaging_Type,
    value: string,
    code: string,
): Promise<void> {
    switch (type) {
        case ProfilePaging_Type.SMS:
            // TODO: integrate AWS SNS or Twilio
            console.log(`[PagingSender] SMS verification code ${code} sent to ${value}`);
            break;
        case ProfilePaging_Type.EMAIL:
            // TODO: integrate AWS SES or nodemailer
            console.log(`[PagingSender] Email verification code ${code} sent to ${value}`);
            break;
    }
}
