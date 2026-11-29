import { IconServerCog } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'server',
        label: 'Admin',
        route: '/admin',
        routeExternal: true,
        tooltip: 'Admin',
        description: 'Manage CloudTAK administration and server settings.',
        icon: IconServerCog,
        badge: 'A',
        requiresSystemAdmin: true,
    }
} satisfies CorePlugin;
