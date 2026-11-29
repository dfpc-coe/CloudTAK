import { IconBug } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'debugger',
        label: 'COT Debugger',
        route: '/menu/debugger',
        tooltip: 'Debugger (Admin)',
        description: 'Inspect and debug COT traffic',
        icon: IconBug,
        badge: 'A',
        requiresSystemAdmin: true,
    },
    routes: [{
        path: 'debugger',
        name: 'home-menu-debugger',
        component: () => import('../../components/CloudTAK/Menu/Debugger.vue')
    }]
} satisfies CorePlugin;
