import { describe, it, expect } from 'vitest';
import { roleLabel, roleRefusal } from './roles.ts';

describe('mission roles', () => {
    it('labels roles', () => {
        expect(roleLabel('MISSION_OWNER')).toBe('Owner');
        expect(roleLabel('MISSION_READONLY_SUBSCRIBER')).toBe('Read Only');
        expect(roleLabel(undefined)).toBe('Unknown');
    });

    it('refuses roles below the default role without a password', () => {
        const mission = { callerRole: 'MISSION_OWNER', defaultRole: 'MISSION_SUBSCRIBER' } as const;
        expect(roleRefusal('MISSION_READONLY_SUBSCRIBER', mission)).toContain('default role (Subscriber)');
        expect(roleRefusal('MISSION_SUBSCRIBER', mission)).toBeUndefined();
        expect(roleRefusal('MISSION_OWNER', mission)).toBeUndefined();
        expect(roleRefusal('MISSION_READONLY_SUBSCRIBER', { callerRole: 'MISSION_OWNER' })).toBeDefined();
    });

    it('allows roles below the default role with a password', () => {
        expect(roleRefusal('MISSION_READONLY_SUBSCRIBER', {
            callerRole: 'MISSION_OWNER',
            defaultRole: 'MISSION_OWNER',
            passwordProtected: true
        })).toBeUndefined();
    });

    it('refuses roles above the caller role', () => {
        expect(roleRefusal('MISSION_OWNER', {
            callerRole: 'MISSION_SUBSCRIBER',
            defaultRole: 'MISSION_READONLY_SUBSCRIBER'
        })).toContain('cannot assign Owner');
    });
});
