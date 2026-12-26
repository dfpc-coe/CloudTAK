/** The requester, as far as access decisions are concerned */
export type Requester = {
    email: string;
    is_admin(): boolean;
};

/**
 * Scoped resources without an owner are Server resources, readable by everyone -
 * owned ones by their owner and System Admins. Mirrors api/common/access.ts
 */
export function canReadScoped(user: Requester, resource: { username: string | null }): boolean {
    return !resource.username || user.is_admin() || resource.username === user.email;
}
