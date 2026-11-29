import { IconHistory } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'history',
            name: 'home-menu-history',
            component: () => import('./MenuHistory.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'history',
            order: 1600,
            label: 'History',
            route: '/menu/history',
            tooltip: 'History',
            description: 'Breadcrumb trails and track history',
            icon: IconHistory,
        });
    }
} satisfies CorePlugin;
