#!/usr/bin/env node
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import process from 'node:process';

/**
 * Download the mobile build secrets from the secrets CloudFormation stack
 *
 * Usage:
 *    node bin/mobile.ts [options]
 *
 * Options:
 *    --stack <name>             Secrets stack (default: tak-cloudtak-secrets-prod)
 *    --platform <ios|android|macos|macos-developer-id>
 *                               Only fetch one platform (default: ios and android)
 *    --profile <aws-profile>    AWS profile (default: ambient credentials, else .deploy profile)
 *    --region <aws-region>      AWS region (default: ambient region, else .deploy region)
 *
 * Writes the Firebase config into the native projects and the signing
 * credentials into app/.capgo-credentials.json, which
 * `capgo build request --use-local-credentials` reads.
 *
 * macos writes the provisioning profile and entitlements into
 * app/src-tauri/appstore/ and the App Store signing credentials into
 * app/.macos-credentials.json, which bin/macos.ts reads.
 * macos-developer-id writes the Developer ID credentials there instead.
 */

const APP_ID = 'io.cloudtak.app';
const PLATFORMS = ['ios', 'android', 'macos', 'macos-developer-id'];
const DEFAULT_PLATFORMS = ['ios', 'android'];
const XCODE_VERSION = '27';

const { values } = parseArgs({
    options: {
        stack: { type: 'string', default: 'tak-cloudtak-secrets-prod' },
        platform: { type: 'string' },
        profile: { type: 'string' },
        region: { type: 'string' }
    }
});

if (values.platform && !PLATFORMS.includes(values.platform)) {
    throw new Error(`--platform must be one of: ${PLATFORMS.join(', ')}`);
}

const platforms = values.platform ? [values.platform] : DEFAULT_PLATFORMS;

const awsArgs: string[] = [];
const ambient = process.env.AWS_PROFILE || process.env.AWS_ACCESS_KEY_ID;
if (values.profile || values.region || !ambient) {
    const deploy = JSON.parse(String(await fs.readFile(new URL('../.deploy', import.meta.url))));
    const profile = values.profile || (ambient ? undefined : deploy.profile);
    const region = values.region || (ambient ? undefined : deploy.region);
    if (profile) awsArgs.push('--profile', profile);
    if (region) awsArgs.push('--region', region);
}

function secret(path: string): { text?: string; base64?: string } {
    const res = JSON.parse(execFileSync('aws', [
        'secretsmanager', 'get-secret-value',
        '--secret-id', `${values.stack}/${path}`,
        '--output', 'json',
        ...awsArgs
    ], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));

    return { text: res.SecretString, base64: res.SecretBinary };
}

function text(path: string): string {
    const value = secret(path).text;
    if (!value) throw new Error(`${values.stack}/${path} has no string value`);
    return value;
}

function base64(path: string): string {
    const value = secret(path).base64;
    if (!value) throw new Error(`${values.stack}/${path} has no binary value`);
    return value;
}

function field(path: string, json: Record<string, unknown>, key: string): string {
    const value = json[key];
    if (typeof value !== 'string' || !value) throw new Error(`${values.stack}/${path} is missing ${key}`);
    return value;
}

function profileName(profile: string): string {
    const name = Buffer.from(profile, 'base64').toString('latin1')
        .match(/<key>Name<\/key>\s*<string>([^<]+)<\/string>/);
    if (!name) throw new Error('Provisioning profile has no Name');
    return name[1];
}

const credentials: Record<string, Record<string, string>> = {};

if (platforms.includes('ios')) {
    await fs.writeFile(
        new URL('../app/ios/App/GoogleService-Info.plist', import.meta.url),
        text('firebase/ios')
    );
    console.error('ok - app/ios/App/GoogleService-Info.plist');

    const signing = JSON.parse(text('apple/signing'));
    const profile = base64('apple/provisioning');

    credentials.ios = {
        BUILD_CERTIFICATE_BASE64: base64('apple/certificate'),
        P12_PASSWORD: field('apple/signing', signing, 'certificatePassword'),
        CAPGO_IOS_PROVISIONING_MAP: JSON.stringify({
            [APP_ID]: { profile, name: profileName(profile) }
        }),
        APP_STORE_CONNECT_TEAM_ID: field('apple/signing', signing, 'teamId'),
        CAPGO_IOS_DISTRIBUTION: 'app_store',
        CAPGO_IOS_XCODE_VERSION: XCODE_VERSION,
        APPLE_KEY_ID: field('apple/signing', signing, 'apiKeyId'),
        APPLE_ISSUER_ID: field('apple/signing', signing, 'apiIssuerId'),
        APPLE_KEY_CONTENT: Buffer.from(field('apple/signing', signing, 'apiKey')).toString('base64')
    };
}

if (platforms.includes('android')) {
    await fs.writeFile(
        new URL('../app/android/app/google-services.json', import.meta.url),
        text('firebase/android')
    );
    console.error('ok - app/android/app/google-services.json');

    const signing = JSON.parse(text('android/signing'));

    credentials.android = {
        ANDROID_KEYSTORE_FILE: base64('android/keystore'),
        KEYSTORE_KEY_ALIAS: field('android/signing', signing, 'keyAlias'),
        KEYSTORE_STORE_PASSWORD: field('android/signing', signing, 'storePassword'),
        KEYSTORE_KEY_PASSWORD: field('android/signing', signing, 'keyPassword'),
        PLAY_CONFIG_JSON: Buffer.from(text('android/play')).toString('base64')
    };
}

if (Object.keys(credentials).length) {
    await fs.writeFile(
        new URL('../app/.capgo-credentials.json', import.meta.url),
        JSON.stringify({ [APP_ID]: credentials }, null, 4),
        { mode: 0o600 }
    );
    console.error('ok - app/.capgo-credentials.json');
}

if (platforms.includes('macos')) {
    const signing = JSON.parse(text('apple/signing'));
    const teamId = field('apple/signing', signing, 'teamId');
    const certificatePassword = field('apple/signing', signing, 'certificatePassword');

    const appstore = new URL('../app/src-tauri/appstore/', import.meta.url);
    await fs.mkdir(appstore, { recursive: true });

    await fs.writeFile(
        new URL('embedded.provisionprofile', appstore),
        Buffer.from(base64('apple/mac-provisioning'), 'base64')
    );
    console.error('ok - app/src-tauri/appstore/embedded.provisionprofile');

    const entitlements = String(await fs.readFile(new URL('../app/src-tauri/Entitlements.plist', import.meta.url)));
    if (!entitlements.includes('</dict>')) throw new Error('Entitlements.plist has no closing </dict>');

    await fs.writeFile(
        new URL('Entitlements.plist', appstore),
        entitlements.replace('</dict>', [
            '    <key>com.apple.application-identifier</key>',
            `    <string>${teamId}.${APP_ID}</string>`,
            '    <key>com.apple.developer.team-identifier</key>',
            `    <string>${teamId}</string>`,
            '</dict>'
        ].join('\n'))
    );
    console.error('ok - app/src-tauri/appstore/Entitlements.plist');

    await fs.writeFile(
        new URL('../app/.macos-credentials.json', import.meta.url),
        JSON.stringify({
            distribution: 'app-store',
            certificate: base64('apple/certificate'),
            certificatePassword,
            installer: base64('apple/mac-installer'),
            installerPassword: typeof signing.installerPassword === 'string' ? signing.installerPassword : certificatePassword,
            apiKeyId: field('apple/signing', signing, 'apiKeyId'),
            apiIssuerId: field('apple/signing', signing, 'apiIssuerId'),
            apiKey: field('apple/signing', signing, 'apiKey')
        }, null, 4),
        { mode: 0o600 }
    );
    console.error('ok - app/.macos-credentials.json');
}

if (platforms.includes('macos-developer-id')) {
    const signing = JSON.parse(text('apple/signing'));

    await fs.writeFile(
        new URL('../app/.macos-credentials.json', import.meta.url),
        JSON.stringify({
            distribution: 'developer-id',
            certificate: base64('apple/developer-id'),
            certificatePassword: typeof signing.developerIdPassword === 'string'
                ? signing.developerIdPassword
                : field('apple/signing', signing, 'certificatePassword'),
            apiKeyId: field('apple/signing', signing, 'apiKeyId'),
            apiIssuerId: field('apple/signing', signing, 'apiIssuerId'),
            apiKey: field('apple/signing', signing, 'apiKey')
        }, null, 4),
        { mode: 0o600 }
    );
    console.error('ok - app/.macos-credentials.json');
}
