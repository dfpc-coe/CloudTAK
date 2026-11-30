import { IconMap } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'basemaps',
            name: 'home-menu-basemaps',
            component: () => import('./MenuBasemaps.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'basemaps',
            order: 400,
            label: 'BaseMaps',
            route: '/menu/basemaps',
            tooltip: 'Basemaps',
            description: 'Switch between available basemaps',
            icon: IconMap,
        });
    }
} satisfies CorePlugin;
