import { IconRoute } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'routes',
        label: 'Routes',
        route: '/menu/routes',
        tooltip: 'Routes',
        description: 'Plan and manage route overlays',
        icon: IconRoute,
    },
    routes: [{
        path: 'routes',
        name: 'home-menu-routes',
        component: () => import('./MenuRoutes.vue')
    },{
        path: 'routes/new',
        name: 'home-menu-routes-new',
        component: () => import('./MenuRoutesNew.vue')
    }]
} satisfies CorePlugin;
