import { IconPackages } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'packages',
        label: 'Data Package',
        route: '/menu/packages',
        tooltip: 'Data Packages',
        description: 'Create and share Data Packages',
        icon: IconPackages,
    }
} satisfies CorePlugin;
