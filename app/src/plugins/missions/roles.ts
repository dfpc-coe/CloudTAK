import type { MissionRoleType } from '../../types.ts';

export const roleOptions: Array<{ value: MissionRoleType; label: string }> = [
    { value: 'MISSION_OWNER', label: 'Owner' },
    { value: 'MISSION_SUBSCRIBER', label: 'Subscriber' },
    { value: 'MISSION_READONLY_SUBSCRIBER', label: 'Read Only' },
];

const rank: Record<MissionRoleType, number> = {
    MISSION_READONLY_SUBSCRIBER: 0,
    MISSION_SUBSCRIBER: 1,
    MISSION_OWNER: 2,
};

export function roleLabel(role?: MissionRoleType): string {
    const option = roleOptions.find((option) => option.value === role);
    return option ? option.label : 'Unknown';
}

/**
 * Mirror TAK Server's validateRoleAssignment: the caller must hold every permission
 * of the role being assigned, and a mission without a password refuses roles below its default role
 */
export function roleRefusal(role: MissionRoleType, mission: {
    callerRole: MissionRoleType;
    defaultRole?: MissionRoleType;
    passwordProtected?: boolean;
}): string | undefined {
    if (rank[role] > rank[mission.callerRole]) {
        return `Your role (${roleLabel(mission.callerRole)}) cannot assign ${roleLabel(role)}`;
    }

    const defaultRole = mission.defaultRole || 'MISSION_SUBSCRIBER';
    if (!mission.passwordProtected && rank[role] < rank[defaultRole]) {
        return `Below the default role (${roleLabel(defaultRole)}) of a Data Sync without a password`;
    }

    return undefined;
}
