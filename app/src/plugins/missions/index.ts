import { IconCloudPin } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'missions',
        label: 'Data Sync',
        route: '/menu/missions',
        tooltip: 'Data Sync',
        description: 'Real-Time Datasets',
        icon: IconCloudPin,
    }
} satisfies CorePlugin;
