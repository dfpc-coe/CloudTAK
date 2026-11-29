import { IconBoxMultiple } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'overlays',
        label: 'Overlays',
        route: '/menu/overlays',
        tooltip: 'Overlays',
        description: 'Toggle and configure data overlays',
        icon: IconBoxMultiple,
    },
    routes: [{
        path: 'overlays',
        name: 'home-menu-overlays',
        component: () => import('./MenuOverlays.vue')
    },{
        path: 'datas',
        name: 'home-menu-datas',
        component: () => import('./MenuOverlayExplorer.vue')
    }]
} satisfies CorePlugin;
