import { IconRoute } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'routes',
        label: 'Routes',
        route: '/menu/routes',
        tooltip: 'Routes',
        description: 'Plan and manage route overlays',
        icon: IconRoute,
    }
} satisfies CorePlugin;
