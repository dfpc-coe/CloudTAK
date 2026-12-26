/**
 * The API answers a request that fails schema validation with a generic `message`
 * ("Validation Error POST /basemap") and lists the rejected values in `messages`
 */
interface ValidationMessage {
    errors?: Array<{ instancePath?: string; message?: string }>;
}

/** Message naming each rejected value, using `labels` for the fields the user sees */
export function validationErrorMessage(
    error: { message: string; messages?: unknown },
    labels: Record<string, string> = {},
): string {
    const groups = Array.isArray(error.messages) ? error.messages as ValidationMessage[] : [];

    const details = groups.flatMap((group) => group?.errors ?? []).flatMap(({ instancePath, message }) => {
        if (!message) return [];

        const field = (instancePath ?? '').split('/').filter(Boolean).join('.');

        return [field ? `${labels[field] ?? field} ${message}` : message];
    });

    return details.length ? [...new Set(details)].join(', ') : error.message;
}
