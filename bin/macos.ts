#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import process from 'node:process';

/**
 * Build and sign the macOS desktop app with the credentials bin/mobile.ts wrote
 *
 * Usage:
 *    node bin/mobile.ts --platform <macos|macos-developer-id>
 *    node bin/macos.ts [options]
 *
 * macos builds the sandboxed app and uploads it to App Store Connect.
 * macos-developer-id builds a notarized .dmg for direct download.
 *
 * Options:
 *    --target <triple>   Rust target (default: universal-apple-darwin)
 *    --no-upload         App Store only: stop after writing the signed .pkg
 */

const PRODUCT = 'CloudTAK';

const { values } = parseArgs({
    allowNegative: true,
    options: {
        target: { type: 'string', default: 'universal-apple-darwin' },
        upload: { type: 'boolean', default: true }
    }
});

if (process.platform !== 'darwin') throw new Error('The macOS build must run on macOS');

const app = fileURLToPath(new URL('../app/', import.meta.url));
const credentials = JSON.parse(String(await fs.readFile(path.join(app, '.macos-credentials.json'))));

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'cloudtak-macos-'));
const keychain = path.join(work, 'build.keychain-db');
const keychainPassword = randomBytes(24).toString('hex');

function run(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): void {
    execFileSync(cmd, args, { stdio: 'inherit', ...opts });
}

function capture(cmd: string, args: string[]): string {
    return execFileSync(cmd, args, { encoding: 'utf8' });
}

function keychains(): string[] {
    return capture('security', ['list-keychains', '-d', 'user'])
        .split('\n')
        .map((line) => line.trim().replace(/^"|"$/g, ''))
        .filter(Boolean);
}

async function importCertificate(name: string, p12: string, password: string): Promise<void> {
    const file = path.join(work, `${name}.p12`);
    await fs.writeFile(file, Buffer.from(p12, 'base64'), { mode: 0o600 });

    execFileSync('security', [
        'import', file,
        '-k', keychain,
        '-f', 'pkcs12',
        '-P', password,
        '-T', '/usr/bin/codesign',
        '-T', '/usr/bin/productbuild'
    ], { stdio: ['ignore', 'ignore', 'inherit'] });
}

function identity(pattern: RegExp, args: string[]): string {
    for (const line of capture('security', ['find-identity', '-v', ...args, keychain]).split('\n')) {
        const match = line.match(/^\s*\d+\)\s+[0-9A-F]{40}\s+"(.+)"/);
        if (match && pattern.test(match[1])) return match[1];
    }

    throw new Error(`No signing identity matching ${pattern} in the imported certificates`);
}

const keys = path.join(work, 'private_keys');
const apiKey = path.join(keys, `AuthKey_${credentials.apiKeyId}.p8`);

function tauri(args: string[], env: NodeJS.ProcessEnv): void {
    run('npx', ['tauri', 'build', '--target', values.target, ...args], {
        cwd: app,
        env: { ...process.env, ...env }
    });
}

async function appStore(): Promise<void> {
    await importCertificate('installer', credentials.installer, credentials.installerPassword);
    trust();

    const signing = identity(/^Apple Distribution: /, ['-p', 'codesigning']);
    const installer = identity(/^(3rd Party Mac Developer Installer|Mac Installer Distribution): /, []);

    tauri(['--bundles', 'app', '--config', 'src-tauri/tauri.appstore.conf.json'], {
        APPLE_SIGNING_IDENTITY: signing
    });

    const bundle = path.join(app, 'src-tauri/target', values.target, 'release/bundle/macos', `${PRODUCT}.app`);
    const pkg = path.join(app, 'src-tauri/target', values.target, 'release/bundle', `${PRODUCT}.pkg`);

    run('xcrun', [
        'productbuild',
        '--sign', installer,
        '--keychain', keychain,
        '--component', bundle, '/Applications',
        pkg
    ]);
    console.error(`ok - ${pkg}`);

    if (!values.upload) return;

    run('xcrun', [
        'altool', '--upload-app',
        '--type', 'macos',
        '--file', pkg,
        '--apiKey', credentials.apiKeyId,
        '--apiIssuer', credentials.apiIssuerId
    ], {
        env: { ...process.env, API_PRIVATE_KEYS_DIR: keys }
    });
    console.error('ok - uploaded to App Store Connect');
}

function developerId(): void {
    trust();

    tauri(['--bundles', 'dmg'], {
        APPLE_SIGNING_IDENTITY: identity(/^Developer ID Application: /, ['-p', 'codesigning']),
        APPLE_API_ISSUER: credentials.apiIssuerId,
        APPLE_API_KEY: credentials.apiKeyId,
        APPLE_API_KEY_PATH: apiKey
    });
}

function trust(): void {
    execFileSync('security', [
        'set-key-partition-list',
        '-S', 'apple-tool:,apple:',
        '-s', '-k', keychainPassword,
        keychain
    ], { stdio: ['ignore', 'ignore', 'inherit'] });

    run('security', ['list-keychains', '-d', 'user', '-s', keychain, ...original]);
}

const original = keychains();

try {
    run('security', ['create-keychain', '-p', keychainPassword, keychain]);
    run('security', ['set-keychain-settings', '-lut', '21600', keychain]);
    run('security', ['unlock-keychain', '-p', keychainPassword, keychain]);

    await importCertificate('distribution', credentials.certificate, credentials.certificatePassword);

    await fs.mkdir(keys);
    await fs.writeFile(apiKey, credentials.apiKey, { mode: 0o600 });

    if (credentials.distribution === 'app-store') {
        await appStore();
    } else if (credentials.distribution === 'developer-id') {
        developerId();
    } else {
        throw new Error(`Unknown distribution in .macos-credentials.json: ${credentials.distribution}`);
    }
} finally {
    try {
        run('security', ['list-keychains', '-d', 'user', '-s', ...original]);
        run('security', ['delete-keychain', keychain]);
    } catch (err) {
        console.error(err);
    }

    await fs.rm(work, { recursive: true, force: true });
}
