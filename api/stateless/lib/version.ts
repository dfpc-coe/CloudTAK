import fs from 'node:fs';

const pkg = JSON.parse(String(fs.readFileSync(new URL('../../package.json', import.meta.url)))) as { version: string };

export const version: string = pkg.version;
