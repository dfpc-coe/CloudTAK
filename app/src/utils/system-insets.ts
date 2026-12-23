/**
 * Native insets the webview cannot report reliably on its own, published as CSS
 * variables for style.scss and the map chrome to consume:
 *
 * - `--status-bar-native-height`: Android's status bar. Android WebViews don't
 *   consistently report env(safe-area-inset-top), so the plugin's measurement is
 *   used as a fallback. It changes when the phone is rotated (the bar is shorter
 *   or hidden in landscape), so it is re-read on every orientation change.
 * - `--keyboard-height-native`: the on-screen keyboard, which does not resize the
 *   webview (Keyboard.resize is 'none'). Only landscape phones act on it - see
 *   `--keyboard-height` in style.scss.
 */
import { StatusBar } from '@capacitor/status-bar';
import { Keyboard } from '@capacitor/keyboard';
import { isAndroidPlatform, isNativePlatform } from './capacitor.ts';

// Insets settle a moment after the resize that announces them
const SETTLE_MS = 150;
const LATE_SETTLE_MS = 600;

function setPx(name: string, px: number): void {
    document.documentElement.style.setProperty(name, `${Math.max(Math.round(px), 0)}px`);
}

/** Publish the Android status bar height for the current orientation (0 while it is hidden) */
export async function syncStatusBarHeight(): Promise<void> {
    if (!isAndroidPlatform()) return;

    const info = await StatusBar.getInfo();
    setPx('--status-bar-native-height', info.visible ? info.height : 0);
}

/**
 * Keep `--status-bar-native-height` current across rotations.
 *
 * @returns a function that stops watching
 */
export function watchStatusBarHeight(): () => void {
    if (!isAndroidPlatform()) return () => undefined;

    let timers: ReturnType<typeof setTimeout>[] = [];

    const refresh = (): void => {
        for (const timer of timers) clearTimeout(timer);

        timers = [SETTLE_MS, LATE_SETTLE_MS].map((delay) => setTimeout(() => {
            syncStatusBarHeight().catch((err: unknown) => {
                console.warn('Failed to refresh the status bar height', err);
            });
        }, delay));
    };

    window.addEventListener('resize', refresh);
    window.addEventListener('orientationchange', refresh);

    return () => {
        window.removeEventListener('resize', refresh);
        window.removeEventListener('orientationchange', refresh);
        for (const timer of timers) clearTimeout(timer);
    };
}

/**
 * Publish the on-screen keyboard height while it is showing.
 *
 * @returns a function that stops watching
 */
export async function watchKeyboardHeight(): Promise<() => void> {
    if (!isNativePlatform()) return () => undefined;

    // `data-keyboard` lets CSS drop chrome that is not worth its room while typing
    const set = (height: number): void => {
        setPx('--keyboard-height-native', height);
        if (height > 0) document.documentElement.dataset.keyboard = 'open';
        else delete document.documentElement.dataset.keyboard;
    };

    const [show, hide] = await Promise.allSettled([
        Keyboard.addListener('keyboardWillShow', ({ keyboardHeight }) => set(keyboardHeight)),
        Keyboard.addListener('keyboardWillHide', () => set(0)),
    ]);

    // One registration failing must not leave the other listening with nothing able to remove it
    if (show.status === 'rejected' || hide.status === 'rejected') {
        for (const result of [show, hide]) {
            if (result.status === 'fulfilled') void result.value.remove();
        }

        throw (show.status === 'rejected' ? show.reason : (hide as PromiseRejectedResult).reason);
    }

    return () => {
        void show.value.remove();
        void hide.value.remove();
        set(0);
    };
}
