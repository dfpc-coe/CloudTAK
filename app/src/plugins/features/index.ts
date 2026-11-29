import { IconMapPin } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'features',
        label: 'Features',
        route: '/menu/features',
        tooltip: 'Features',
        description: 'Saved features, events, and devices',
        icon: IconMapPin,
    }
} satisfies CorePlugin;
