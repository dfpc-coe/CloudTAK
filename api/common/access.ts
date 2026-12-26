export enum ResourceCreationScope {
    SERVER = 'server',
    USER = 'user',
}

/** The requester, as far as access decisions are concerned */
export type Requester = {
    email: string;
    is_admin(): boolean;
};

/** Personal resources belong to one user - not even a System Admin may act on them */
export function isOwner(user: Requester, resource: { username: string | null }): boolean {
    return resource.username === user.email;
}

/** Owned resources are open to their owner and to System Admins */
export function isOwnerOrAdmin(user: Requester, resource: { username: string | null }): boolean {
    return user.is_admin() || isOwner(user, resource);
}

/** Scoped resources without an owner are Server resources, readable by everyone */
export function canReadScoped(user: Requester, resource: { username: string | null }): boolean {
    return !resource.username || isOwnerOrAdmin(user, resource);
}

/** Server resources are writable by System Admins only */
export function canWriteScoped(user: Requester, resource: { username: string | null }): boolean {
    return resource.username ? isOwnerOrAdmin(user, resource) : user.is_admin();
}

/** Only System Admins may place a resource in the Server scope */
export function canScope(user: Requester, scope: ResourceCreationScope | undefined): boolean {
    return scope !== ResourceCreationScope.SERVER || user.is_admin();
}

/** The owner of a resource placed in the given scope - null for a Server resource */
export function scopeOwner(user: Requester, scope: ResourceCreationScope | undefined): string | null {
    return user.is_admin() && scope !== ResourceCreationScope.USER ? null : user.email;
}
