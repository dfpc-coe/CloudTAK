import { IconNetwork } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'connections',
        label: 'Connections',
        route: '/menu/connections',
        tooltip: 'Connections (Admin)',
        description: 'Manage Integrations',
        icon: IconNetwork,
        badge: 'A',
        requiresAgencyAdmin: true,
    },
    routes: [{
        path: 'connections',
        name: 'home-menu-connections',
        component: () => import('../../components/CloudTAK/Menu/MenuConnections.vue')
    }]
} satisfies CorePlugin;
