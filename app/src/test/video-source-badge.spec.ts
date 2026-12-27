import { describe, expect, it } from 'vitest';
import { iconPaths } from '../lib/video-source-badge.ts';

const TYPES = ['uas-rotor', 'rotor', 'fixedwing', 'vehicle', 'personal', 'screenshare', 'unknown'];

describe('iconPaths', () => {
    it('gives every source type the outlines of its own icon', () => {
        const drawn = TYPES.map((type) => iconPaths(type).join(' '));

        expect(drawn.every((paths) => paths.length > 0)).toBe(true);
        expect(new Set(drawn).size).toBe(TYPES.length);
    });

    it('shows a type without an icon of its own as an unknown source', () => {
        expect(iconPaths('fixed')).toEqual(iconPaths('unknown'));
    });
});
