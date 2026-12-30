import { describe, expect, it } from 'vitest';
import { TEAM_COLORS, strokeColorFor, textColorFor } from './team-colors.ts';

describe('TEAM_COLORS', () => {
    it('matches ATAK\'s Icon2525cIconAdapter.teamToColor() values', () => {
        expect(TEAM_COLORS).toEqual({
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
        });
    });

    it('has 14 entries - every TAK team colour, none omitted', () => {
        expect(Object.keys(TEAM_COLORS)).toHaveLength(14);
    });
});

describe('strokeColorFor', () => {
    it('picks a black border for light marker colours', () => {
        expect(strokeColorFor(TEAM_COLORS.White)).toBe('#000000');
        expect(strokeColorFor(TEAM_COLORS.Yellow)).toBe('#000000');
        expect(strokeColorFor(TEAM_COLORS.Cyan)).toBe('#000000');
    });

    it('picks a white border for dark marker colours', () => {
        expect(strokeColorFor(TEAM_COLORS.Red)).toBe('#ffffff');
        expect(strokeColorFor(TEAM_COLORS.Maroon)).toBe('#ffffff');
        expect(strokeColorFor(TEAM_COLORS.Blue)).toBe('#ffffff');
        expect(strokeColorFor(TEAM_COLORS['Dark Blue'])).toBe('#ffffff');
        expect(strokeColorFor(TEAM_COLORS['Dark Green'])).toBe('#ffffff');
    });

    it('is case-insensitive and tolerates a missing leading #', () => {
        expect(strokeColorFor('#ffffff')).toBe('#000000');
        expect(strokeColorFor('ffffff')).toBe('#000000');
        expect(strokeColorFor('FFFFFF')).toBe('#000000');
    });

    it('falls back to white for a value that cannot be parsed as #rrggbb', () => {
        expect(strokeColorFor('')).toBe('#ffffff');
        expect(strokeColorFor('not-a-color')).toBe('#ffffff');
        expect(strokeColorFor('#fff')).toBe('#ffffff');
        expect(strokeColorFor('#gggggg')).toBe('#ffffff');
    });

    it('sits right at the luminance threshold boundary', () => {
        expect(strokeColorFor('#999999')).toBe('#ffffff');
        expect(strokeColorFor('#9a9a9a')).toBe('#000000');
    });
});

describe('textColorFor', () => {
    it('gives letters on every team colour at least 4.5:1 contrast', () => {
        const luminance = (hex: string) => [1, 3, 5]
            .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
            .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);

        for (const fill of Object.values(TEAM_COLORS)) {
            const [light, dark] = [luminance(fill), luminance(textColorFor(fill))].sort((a, b) => b - a);
            expect((light + 0.05) / (dark + 0.05), fill).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('uses black where the border colour rule would pick white', () => {
        expect(textColorFor(TEAM_COLORS.Green)).toBe('#000000');
        expect(textColorFor(TEAM_COLORS.Orange)).toBe('#000000');
    });
});
