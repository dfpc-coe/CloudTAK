import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const stage = process.argv.includes('--stage');

const pkg_root = JSON.parse(String(await fs.readFile(new URL('../package.json', import.meta.url))));
const pkg_api = JSON.parse(String(await fs.readFile(new URL('../api/package.json', import.meta.url))));
const pkg_web = JSON.parse(String(await fs.readFile(new URL('../app/package.json', import.meta.url))));
const capacitor = JSON.parse(String(await fs.readFile(new URL('../app/capacitor.config.json', import.meta.url))));
const xcodeproj = String(await fs.readFile(new URL('../app/ios/App/App.xcodeproj/project.pbxproj', import.meta.url)));
const gradle = String(await fs.readFile(new URL('../app/android/app/build.gradle', import.meta.url)));

console.error('ok version - ' + pkg_root.version);

pkg_api.version = pkg_root.version;
pkg_web.version = pkg_root.version;
capacitor.plugins.CapacitorUpdater.version = pkg_root.version;

const [major, minor, patch] = pkg_root.version.split('.').map(Number);
const versionCode = major * 1000000 + minor * 1000 + patch;
const marketingVersion = `${major + 4}.${minor}.${patch}`;

const updated = [
    new URL('../api/package.json', import.meta.url),
    new URL('../app/package.json', import.meta.url),
    new URL('../app/capacitor.config.json', import.meta.url),
    new URL('../app/ios/App/App.xcodeproj/project.pbxproj', import.meta.url),
    new URL('../app/android/app/build.gradle', import.meta.url)
];

await fs.writeFile(updated[0], JSON.stringify(pkg_api, null, 4));
await fs.writeFile(updated[1], JSON.stringify(pkg_web, null, 4));
await fs.writeFile(updated[2], JSON.stringify(capacitor, null, 4));
await fs.writeFile(updated[3], xcodeproj.replace(
    /MARKETING_VERSION = [^;]+;/g,
    `MARKETING_VERSION = ${marketingVersion};`
));
await fs.writeFile(updated[4], gradle
    .replace(/versionCode \d+/, `versionCode ${versionCode}`)
    .replace(/versionName "[^"]*"/, `versionName "${pkg_root.version}"`)
);

console.error('ok saved');

if (stage) {
    const root = fileURLToPath(new URL('../', import.meta.url));
    execFileSync('git', ['add', ...updated.map(fileURLToPath)], { cwd: root, stdio: 'inherit' });
    console.error('ok staged');
}
