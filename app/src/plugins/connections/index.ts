import { IconNetwork } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'connections',
            name: 'home-menu-connections',
            component: () => import('./MenuConnections.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'connections',
            order: 1300,
            label: 'Connections',
            route: '/menu/connections',
            tooltip: 'Connections (Admin)',
            description: 'Manage Integrations',
            icon: IconNetwork,
            badge: 'A',
            requiresAgencyAdmin: true,
        });
    }
} satisfies CorePlugin;
