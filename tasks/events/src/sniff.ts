import fs from 'node:fs';
import { openRegular } from './utils.ts';

// The magic bytes for a ZIP: "PK\x03\x04".
const ZIP_MAGIC_BYTES = Buffer.from([0x50, 0x4B, 0x03, 0x04]);

// The magic bytes for PMTiles: "PMTiles" (7 bytes) + version (1 byte = 0x03)
const PMTILES_MAGIC_BYTES = Buffer.from('PMTiles\x03', 'utf8');

function startsWith(filePath: string, magic: Buffer): boolean {
    let fd: number | undefined;
    try {
        fd = openRegular(filePath);
        const buffer = Buffer.alloc(magic.length);
        fs.readSync(fd, buffer, 0, magic.length, 0);

        return buffer.equals(magic);
    } catch (error) {
        console.error(`Error reading file '${filePath}': ${(error as Error).message}`);
        return false;
    } finally {
        if (fd !== undefined) fs.closeSync(fd);
    }
}

export async function isZipFile(filePath: string): Promise<boolean> {
    return startsWith(filePath, ZIP_MAGIC_BYTES);
}

/**
 * Check if a file is a valid PMTiles file by verifying the magic number
 * PMTiles files start with "PMTiles" followed by version byte (0x03 for v3)
 * @param filePath Path to the file to check
 * @returns true if the file has a valid PMTiles magic number
 */
export async function isPMTiles(filePath: string): Promise<boolean> {
    return startsWith(filePath, PMTILES_MAGIC_BYTES);
}
