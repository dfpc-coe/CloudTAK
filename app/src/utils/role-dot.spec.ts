import { describe, expect, it } from 'vitest';
import { parseRoleDotId } from './role-dot.ts';

describe('parseRoleDotId', () => {
    it('splits the colours from the role letters', () => {
        expect(parseRoleDotId('role-dot|#00FF00|#ffffff|TL'))
            .toEqual({ fill: '#00FF00', border: '#ffffff', label: 'TL' });
    });

    it('reads a plain dot as an empty label', () => {
        expect(parseRoleDotId('role-dot|#00FF00|#ffffff|').label).toBe('');
    });

    it('keeps a separator that is part of the letters', () => {
        expect(parseRoleDotId('role-dot|#00FF00|#ffffff|A|B').label).toBe('A|B');
    });
});
