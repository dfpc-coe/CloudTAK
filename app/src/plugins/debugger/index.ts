import { IconBug } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'debugger',
            name: 'home-menu-debugger',
            component: () => import('./Debugger.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'debugger',
            order: 1400,
            label: 'COT Debugger',
            route: '/menu/debugger',
            tooltip: 'Debugger (Admin)',
            description: 'Inspect and debug COT traffic',
            icon: IconBug,
            badge: 'A',
            requiresSystemAdmin: true,
        });
    }
} satisfies CorePlugin;
