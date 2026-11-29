import { IconFiles } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'files',
        label: 'Files',
        route: '/menu/files',
        tooltip: 'Files',
        description: 'Browse your uploaded and offline files',
        icon: IconFiles,
    },
    routes: [{
        path: 'files',
        name: 'home-menu-files',
        component: () => import('./MenuFiles.vue')
    },{
        path: 'imports',
        name: 'home-menu-imports',
        component: () => import('./MenuImports.vue')
    },{
        path: 'imports/:import',
        name: 'home-menu-import',
        component: () => import('./MenuImport.vue')
    }]
} satisfies CorePlugin;
