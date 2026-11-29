import { IconHistory } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'history',
        label: 'History',
        route: '/menu/history',
        tooltip: 'History',
        description: 'Breadcrumb trails and track history',
        icon: IconHistory,
    }
} satisfies CorePlugin;
