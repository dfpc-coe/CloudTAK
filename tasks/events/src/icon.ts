/**
 * Resize icons to PNG in a process of their own
 *
 * Reads a JSON array of base64 images on stdin and writes a JSON array of
 * base64 PNGs, or null for an image that could not be read, to stdout
 */

import Sharp from 'sharp';

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);

const icons = JSON.parse(Buffer.concat(chunks).toString()) as string[];
const resized: Array<string | null> = [];

for (const icon of icons) {
    try {
        const contents = await Sharp(Buffer.from(icon, 'base64'))
            .resize({ height: 32, withoutEnlargement: true })
            .png()
            .toBuffer();

        resized.push(contents.toString('base64'));
    } catch (err) {
        console.error(`failed to resize icon: ${String(err)}`);
        resized.push(null);
    }
}

process.stdout.write(JSON.stringify(resized));
