/**
 * Join a password and a one-time Authentication Code for backends that read
 * the code appended to the password (ie: Authentik LDAP "password;123456",
 * FreeIPA "password123456").
 *
 * An empty code leaves the password unchanged so users without a code enrolled
 * can still sign in. Whitespace is stripped from the code ("123 456").
 *
 * The result is a credential - never log or persist it.
 */
export function appendLoginCode(password: string, code: string | undefined, separator = ';'): string {
    const clean = (code ?? '').replace(/\s+/g, '');
    if (!clean) return password;
    return `${password}${separator}${clean}`;
}
