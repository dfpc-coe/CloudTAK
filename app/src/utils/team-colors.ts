// ATAK team colours (Icon2525cIconAdapter.teamToColor())
export const TEAM_COLORS: Record<string, string> = {
    White: '#FFFFFF',
    Yellow: '#FFFF00',
    Orange: '#FF7700',
    Magenta: '#FF00FF',
    Red: '#FF0000',
    Maroon: '#7F0000',
    Purple: '#7F007F',
    'Dark Blue': '#00007F',
    Blue: '#0000FF',
    Cyan: '#00FFFF',
    Teal: '#007F7F',
    Green: '#00FF00',
    'Dark Green': '#007F00',
    Brown: '#A0714F',
};

// Black border for light fills, white otherwise
export function strokeColorFor(hex: string): string {
    const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!match) return '#ffffff';

    const r = parseInt(match[1], 16);
    const g = parseInt(match[2], 16);
    const b = parseInt(match[3], 16);

    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

    return luminance > 0.6 ? '#000000' : '#ffffff';
}

/**
 * Black or white, whichever contrasts more with a fill (WCAG relative luminance)
 *
 * For text on a team colour. strokeColorFor() puts white on Green, Orange and
 * Magenta, which is fine for a border but unreadable as letters
 */
export function textColorFor(hex: string): string {
    const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!match) return '#000000';
    const [r, g, b] = match.slice(1).map((part) => {
        const c = parseInt(part, 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}
