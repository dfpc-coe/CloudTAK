import MenuSettings from './MenuSettings.vue';
import { IconSettings } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'settings',
        label: 'Settings',
        route: '/menu/settings',
        tooltip: 'Display Settings',
        description: 'Adjust personal display preferences.',
        icon: IconSettings,
    },
    routes: [{
        path: 'settings',
        name: 'home-menu-settings',
        component: MenuSettings
    },{
        path: 'settings/tokens',
        name: 'home-menu-settings-tokens',
        component: () => import('./MenuSettingsTokens.vue')
    },{
        path: 'settings/passkeys',
        name: 'home-menu-settings-passkeys',
        component: () => import('./MenuSettingsPasskeys.vue')
    },{
        path: 'settings/sessions',
        name: 'home-menu-settings-sessions',
        component: () => import('./MenuSettingsSessions.vue')
    },{
        path: 'settings/notifications',
        name: 'home-menu-settings-notifications',
        component: () => import('./MenuSettingsNotifications.vue')
    },{
        path: 'settings/paging',
        name: 'home-menu-settings-paging',
        component: () => import('./MenuSettingsPaging.vue')
    },{
        path: 'settings/callsign',
        name: 'home-menu-settings-callsign',
        component: () => import('./MenuSettingsCallsign.vue')
    },{
        path: 'settings/display',
        name: 'home-menu-settings-display',
        component: () => import('./MenuSettingsDisplay.vue')
    },{
        path: 'settings/plugins',
        name: 'home-menu-settings-plugins',
        component: () => import('./MenuSettingsPlugins.vue')
    },{
        path: 'settings/permissions',
        name: 'home-menu-settings-permissions',
        component: () => import('./MenuSettingsPermissions.vue')
    }]
} satisfies CorePlugin;
