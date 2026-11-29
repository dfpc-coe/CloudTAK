import { IconHistory } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'history',
        label: 'History',
        route: '/menu/history',
        tooltip: 'History',
        description: 'Breadcrumb trails and track history',
        icon: IconHistory,
    },
    routes: [{
        path: 'history',
        name: 'home-menu-history',
        component: () => import('../../components/CloudTAK/Menu/MenuHistory.vue')
    }]
} satisfies CorePlugin;
