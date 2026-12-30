import { describe, expect, it } from 'vitest';
import { roleLabel } from './role-label.ts';

describe('roleLabel', () => {
    it.each([
        ['Team Member', ''],
        ['Team Lead', 'TL'],
        ['HQ', 'HQ'],
        ['Medic', '+'],
        ['RTO', 'R'],
        ['K9', 'K9'],
        ['Sniper', 'S'],
        ['Forward Observer', 'FO']
    ])('shows %s as "%s"', (role, label) => {
        expect(roleLabel({ role })).toBe(label);
    });

    it('prefers a custom role abbreviation over the fallback role', () => {
        expect(roleLabel({ role: 'HQ', customRoleAbbreviation: 'SO' })).toBe('SO');
    });

    it('uses the role when the abbreviation is blank or not a string', () => {
        expect(roleLabel({ role: 'HQ', customRoleAbbreviation: '  ' })).toBe('HQ');
        expect(roleLabel({ role: 'HQ', customRoleAbbreviation: 7 })).toBe('HQ');
    });

    it('is blank for a missing group or an unknown role', () => {
        expect(roleLabel(undefined)).toBe('');
        expect(roleLabel({})).toBe('');
        expect(roleLabel({ role: 'Astronaut' })).toBe('');
        expect(roleLabel({ role: 'constructor' })).toBe('');
    });

    it('cleans and caps the abbreviation, which another client wrote', () => {
        expect(roleLabel({ customRoleAbbreviation: ' S\u0000 O\u200B\n' })).toBe('SO');
        expect(roleLabel({ customRoleAbbreviation: 'ABCDEFG' })).toBe('ABC');
        expect(roleLabel({ customRoleAbbreviation: '🚒🚒🚒🚒' })).toBe('🚒🚒🚒');
    });
});
