import { IconPackages } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'packages',
        label: 'Data Package',
        route: '/menu/packages',
        tooltip: 'Data Packages',
        description: 'Create and share Data Packages',
        icon: IconPackages,
    },
    routes: [{
        path: 'packages',
        name: 'home-menu-packages',
        component: () => import('./MenuPackages.vue')
    },{
        path: 'packages/:package',
        name: 'home-menu-package',
        component: () => import('./MenuPackage.vue')
    }]
} satisfies CorePlugin;
