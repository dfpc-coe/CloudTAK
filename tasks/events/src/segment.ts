/** Encode a value as exactly one URL path segment */
export function segment(value: string | number): string {
    const str = String(value);

    if (str === '' || str === '.' || str === '..') {
        throw new Error('Invalid path segment');
    }

    return encodeURIComponent(str);
}
