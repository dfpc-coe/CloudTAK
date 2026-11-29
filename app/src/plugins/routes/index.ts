import { IconRoute } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'routes',
            name: 'home-menu-routes',
            component: () => import('./MenuRoutes.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'routes/new',
            name: 'home-menu-routes-new',
            component: () => import('./MenuRoutesNew.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'routes',
            order: 1000,
            label: 'Routes',
            route: '/menu/routes',
            tooltip: 'Routes',
            description: 'Plan and manage route overlays',
            icon: IconRoute,
        });
    }
} satisfies CorePlugin;
