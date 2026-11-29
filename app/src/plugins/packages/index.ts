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
        component: () => import('../../components/CloudTAK/Menu/MenuPackages.vue')
    },{
        path: 'packages/:package',
        name: 'home-menu-package',
        component: () => import('../../components/CloudTAK/Menu/MenuPackage.vue')
    }]
} satisfies CorePlugin;
