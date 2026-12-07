import { isNativePlatform } from '../utils/capacitor.ts';
import { useAppStore } from '../stores/app.ts';
import { server } from '../std.ts';

/**
 * Register this device's FCM token on the current login session.
 * The server drops it when the session ends, so it is sent on every
 * launch and token rotation. No-op off native platforms or without a token.
 */
export async function syncPushToken(token: string | null): Promise<void> {
    if (!isNativePlatform() || !token) return;

    const appStore = useAppStore();
    const [username, session] = await Promise.all([appStore.getUsername(), appStore.getSessionId()]);
    if (!username || !session) return;

    const res = await server.PATCH('/api/user/{:username}/session/{:session}', {
        params: { path: { ':username': username, ':session': session } },
        body: { push_token: token },
    });

    if (res.error) throw new Error(res.error.message);
}
