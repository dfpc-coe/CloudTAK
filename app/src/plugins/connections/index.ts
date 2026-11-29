import { IconNetwork } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'connections',
        label: 'Connections',
        route: '/menu/connections',
        tooltip: 'Connections (Admin)',
        description: 'Manage Integrations',
        icon: IconNetwork,
        badge: 'A',
        requiresAgencyAdmin: true,
    }
} satisfies CorePlugin;
