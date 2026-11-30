import { IconPhoto } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'iconsets',
            name: 'home-menu-iconsets',
            component: () => import('./MenuIconsets.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'iconset/:iconset',
            name: 'home-menu-iconset',
            component: () => import('./MenuIconset.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'iconset/:iconset/:icon',
            name: 'home-menu-iconset-icon',
            component: () => import('./MenuIcon.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'iconsets',
            order: 1200,
            label: 'Iconsets',
            route: '/menu/iconsets',
            tooltip: 'Iconsets',
            description: 'Customize Icons',
            icon: IconPhoto,
        });
    }
} satisfies CorePlugin;
