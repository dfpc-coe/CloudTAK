/** Letters ATAK draws inside the team dot for its built-in roles. Team Member has none */
const BUILTIN_ROLE_LABELS: Record<string, string> = {
    'Team Lead': 'TL',
    'HQ': 'HQ',
    'Medic': '+',
    'RTO': 'R',
    'K9': 'K9',
    'Sniper': 'S',
    'Forward Observer': 'FO'
};

/** More than this does not fit in a dot */
export const ROLE_LABEL_MAX = 3;

/**
 * The letters for a CoT `<__group>`, or '' for a plain dot
 *
 * A custom role (ATAK role file) sends its own abbreviation and a built-in
 * `role` as the fallback for clients without the file, so the abbreviation wins.
 * It is free text from another client, hence the clean up and the cap
 */
export function roleLabel(group?: { role?: unknown; customRoleAbbreviation?: unknown }): string {
    if (!group) return '';

    if (typeof group.customRoleAbbreviation === 'string') {
        const custom = Array.from(group.customRoleAbbreviation.replace(/[\p{C}\p{Z}]/gu, ''))
            .slice(0, ROLE_LABEL_MAX)
            .join('');

        if (custom) return custom;
    }

    return typeof group.role === 'string' && Object.hasOwn(BUILTIN_ROLE_LABELS, group.role)
        ? BUILTIN_ROLE_LABELS[group.role]
        : '';
}
