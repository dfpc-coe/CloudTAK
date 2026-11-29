import { IconPhoto } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'iconsets',
        label: 'Iconsets',
        route: '/menu/iconsets',
        tooltip: 'Iconsets',
        description: 'Customize Icons',
        icon: IconPhoto,
    },
    routes: [{
        path: 'iconsets',
        name: 'home-menu-iconsets',
        component: () => import('./MenuIconsets.vue')
    },{
        path: 'iconset/:iconset',
        name: 'home-menu-iconset',
        component: () => import('./MenuIconset.vue')
    },{
        path: 'iconset/:iconset/:icon',
        name: 'home-menu-iconset-icon',
        component: () => import('./MenuIcon.vue')
    }]
} satisfies CorePlugin;
