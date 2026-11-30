import MenuSettings from './MenuSettings.vue';
import { IconSettings } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'settings',
            name: 'home-menu-settings',
            component: MenuSettings
        }, 'home-menu');

        api.routes.add({
            path: 'settings/tokens',
            name: 'home-menu-settings-tokens',
            component: () => import('./MenuSettingsTokens.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/passkeys',
            name: 'home-menu-settings-passkeys',
            component: () => import('./MenuSettingsPasskeys.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/sessions',
            name: 'home-menu-settings-sessions',
            component: () => import('./MenuSettingsSessions.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/notifications',
            name: 'home-menu-settings-notifications',
            component: () => import('./MenuSettingsNotifications.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/paging',
            name: 'home-menu-settings-paging',
            component: () => import('./MenuSettingsPaging.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/callsign',
            name: 'home-menu-settings-callsign',
            component: () => import('./MenuSettingsCallsign.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/display',
            name: 'home-menu-settings-display',
            component: () => import('./MenuSettingsDisplay.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/plugins',
            name: 'home-menu-settings-plugins',
            component: () => import('./MenuSettingsPlugins.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'settings/permissions',
            name: 'home-menu-settings-permissions',
            component: () => import('./MenuSettingsPermissions.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'settings',
            order: 1700,
            label: 'Settings',
            route: '/menu/settings',
            tooltip: 'Display Settings',
            description: 'Adjust personal display preferences.',
            icon: IconSettings,
        });
    }
} satisfies CorePlugin;
