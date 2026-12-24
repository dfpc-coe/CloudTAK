import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('../', import.meta.url).pathname;

// Authentication and server bootstrap run before there is anyone to check access for
const BEFORE_AUTH = new Set(['common/auth.ts', 'common/config.ts']);

const RAW_LOAD = /models\s*\.\s*(\w+)\s*\.\s*(?:augmented_from|from)\s*\(/g;

function sources(dir: string): Array<string> {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return sources(file);
        return file.endsWith('.ts') ? [file] : [];
    });
}

function owned(file: string): boolean {
    return file.includes('/control/')
        || file.startsWith('common/models')
        || BEFORE_AUTH.has(file);
}

test('Models are only loaded through a control', () => {
    const raw: Array<string> = [];

    for (const file of ['common', 'stateful', 'stateless'].flatMap(sources)) {
        if (owned(file)) continue;

        const source = fs.readFileSync(path.join(root, file), 'utf8');

        for (const match of source.matchAll(RAW_LOAD)) {
            const line = source.slice(0, match.index).split('\n').length;
            raw.push(`${file}:${line} ${match[1]}`);
        }
    }

    assert.deepEqual(raw, [], 'Load rows with a control - from() for a requester, fromUnchecked() when there is nobody to check');
});
