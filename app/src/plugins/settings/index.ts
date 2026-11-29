import { IconSettings } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'settings',
        label: 'Settings',
        route: '/menu/settings',
        tooltip: 'Display Settings',
        description: 'Adjust personal display preferences.',
        icon: IconSettings,
    }
} satisfies CorePlugin;
