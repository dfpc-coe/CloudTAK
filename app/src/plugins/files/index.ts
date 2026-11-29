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
        component: () => import('../../components/CloudTAK/Menu/MenuFiles.vue')
    },{
        path: 'imports',
        name: 'home-menu-imports',
        component: () => import('../../components/CloudTAK/Menu/MenuImports.vue')
    },{
        path: 'imports/:import',
        name: 'home-menu-import',
        component: () => import('../../components/CloudTAK/Menu/MenuImport.vue')
    }]
} satisfies CorePlugin;
