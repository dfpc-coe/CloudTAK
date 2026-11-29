import { IconPackages } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'packages',
            name: 'home-menu-packages',
            component: () => import('./MenuPackages.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'packages/:package',
            name: 'home-menu-package',
            component: () => import('./MenuPackage.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'packages',
            order: 600,
            label: 'Data Package',
            route: '/menu/packages',
            tooltip: 'Data Packages',
            description: 'Create and share Data Packages',
            icon: IconPackages,
        });
    }
} satisfies CorePlugin;
