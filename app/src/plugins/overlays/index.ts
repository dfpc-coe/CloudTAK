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
    }
} satisfies CorePlugin;
