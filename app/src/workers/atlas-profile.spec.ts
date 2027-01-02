import { describe, expect, it } from 'vitest';
import AtlasProfile from './atlas-profile.ts';

/** A loaded profile, as far as the self marker needs one */
function profile(): AtlasProfile {
    return Object.assign(Object.create(AtlasProfile.prototype) as AtlasProfile, {
        server: { version: '1.0.0' },
        username: 'user@example.com',
        location: {}
    });
}

describe('AtlasProfile.selfFeature', () => {
    it('carries the accuracy of a fix as ce', () => {
        expect(profile().selfFeature([174.7, -41.3], 5).properties.ce).toBe(5);
    });

    // iOS reports a negative horizontalAccuracy for a fix it cannot rate
    it.each([-1, 0])('leaves ce out for an accuracy of %i', (accuracy) => {
        expect(profile().selfFeature([174.7, -41.3], accuracy).properties.ce).toBeUndefined();
    });
});
