import MenuSettings from '../../components/CloudTAK/Menu/MenuSettings.vue';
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
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsTokens.vue')
    },{
        path: 'settings/passkeys',
        name: 'home-menu-settings-passkeys',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsPasskeys.vue')
    },{
        path: 'settings/sessions',
        name: 'home-menu-settings-sessions',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsSessions.vue')
    },{
        path: 'settings/notifications',
        name: 'home-menu-settings-notifications',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsNotifications.vue')
    },{
        path: 'settings/paging',
        name: 'home-menu-settings-paging',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsPaging.vue')
    },{
        path: 'settings/callsign',
        name: 'home-menu-settings-callsign',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsCallsign.vue')
    },{
        path: 'settings/display',
        name: 'home-menu-settings-display',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsDisplay.vue')
    },{
        path: 'settings/plugins',
        name: 'home-menu-settings-plugins',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsPlugins.vue')
    },{
        path: 'settings/permissions',
        name: 'home-menu-settings-permissions',
        component: () => import('../../components/CloudTAK/Menu/MenuSettingsPermissions.vue')
    }]
} satisfies CorePlugin;
