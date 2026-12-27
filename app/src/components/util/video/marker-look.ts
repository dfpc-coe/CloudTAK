/**
 * How the map draws a point, so a video can draw it the same way. Follows the
 * point layers of utils/styles.ts
 */
import { renderedIconImage } from '../../../base/cot.ts';
import { TEAM_COLORS } from '../../../utils/team-colors.ts';
import type { Feature } from '../../../types.ts';
import type { MarkerLook } from './marker-layout.ts';

/** The map's colour for a point which has neither an icon nor a colour */
const PLAIN_COLOR = '#00FF00';

export function markerLook(properties: Feature['properties']): MarkerLook {
    // A team member is drawn as a dot of the team's colour, whatever else it carries
    if (properties.group) return { color: TEAM_COLORS[properties.group.name] ?? '#FFFFFF' };

    return {
        icon: renderedIconImage(properties),
        // For a point without an icon, and while an icon is loading
        color: typeof properties['marker-color'] === 'string' ? properties['marker-color'] : PLAIN_COLOR
    };
}
