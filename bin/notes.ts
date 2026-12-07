#!/usr/bin/env node
import fs from 'node:fs/promises';
import process from 'node:process';

/**
 * Print store release notes for a version from CHANGELOG.md
 *
 * Usage:
 *    node bin/notes.ts [version] [--limit <chars>]
 *
 * Defaults to the package.json version and the 500 character Google Play limit.
 * Whole bullet points are included until the limit is reached, followed by a
 * link to the full GitHub release.
 */

const args = process.argv.slice(2);
const limitArg = args.indexOf('--limit');
const limit = limitArg === -1 ? 500 : Number(args.splice(limitArg, 2)[1]);
if (!Number.isInteger(limit) || limit <= 0) throw new Error('--limit must be a positive integer');

const pkg = JSON.parse(String(await fs.readFile(new URL('../package.json', import.meta.url))));
const version = `v${(args[0] || pkg.version).replace(/^v/, '')}`;
const repo = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
const footer = `For all changes see ${repo}/releases/tag/${version}`;

const changelog = String(await fs.readFile(new URL('../CHANGELOG.md', import.meta.url))).split('\n');
const start = changelog.findIndex((line) => line.startsWith(`### ${version} `) || line === `### ${version}`);

const bullets: string[] = [];
if (start !== -1) {
    for (const raw of changelog.slice(start + 1)) {
        if (raw.startsWith('### ')) break;

        const line = raw.replace(/:[a-z0-9_+-]+:\s*/g, '').trimEnd();
        if (/^- /.test(line)) {
            bullets.push(line);
        } else if (line.trim() && bullets.length) {
            bullets[bullets.length - 1] += `\n${line}`;
        }
    }
}

const length = (str: string): number => [...str].length;

const notes: string[] = [];
for (const bullet of bullets) {
    if (length([...notes, bullet, '', footer].join('\n')) > limit) break;
    notes.push(bullet);
}

console.log(notes.length ? [...notes, '', footer].join('\n') : footer);
