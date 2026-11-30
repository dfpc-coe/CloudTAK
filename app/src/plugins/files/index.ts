import { IconFiles } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'files',
            name: 'home-menu-files',
            component: () => import('./MenuFiles.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'imports',
            name: 'home-menu-imports',
            component: () => import('./MenuImports.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'imports/:import',
            name: 'home-menu-import',
            component: () => import('./MenuImport.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'files',
            order: 1100,
            label: 'Files',
            route: '/menu/files',
            tooltip: 'Files',
            description: 'Browse your uploaded and offline files',
            icon: IconFiles,
        });
    }
} satisfies CorePlugin;
