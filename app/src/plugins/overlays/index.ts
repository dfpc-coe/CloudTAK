import { IconBoxMultiple } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'overlays',
            name: 'home-menu-overlays',
            component: () => import('./MenuOverlays.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'datas',
            name: 'home-menu-datas',
            component: () => import('./MenuOverlayExplorer.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'overlays',
            order: 200,
            label: 'Overlays',
            route: '/menu/overlays',
            tooltip: 'Overlays',
            description: 'Toggle and configure data overlays',
            icon: IconBoxMultiple,
        });
    }
} satisfies CorePlugin;
