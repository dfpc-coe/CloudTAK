import { IconMap } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'basemaps',
        label: 'BaseMaps',
        route: '/menu/basemaps',
        tooltip: 'Basemaps',
        description: 'Switch between available basemaps',
        icon: IconMap,
    },
    routes: [{
        path: 'basemaps',
        name: 'home-menu-basemaps',
        component: () => import('./MenuBasemaps.vue')
    }]
} satisfies CorePlugin;
