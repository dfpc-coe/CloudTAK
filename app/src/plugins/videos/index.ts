import { IconVideo } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'videos',
        label: 'Videos',
        route: '/menu/videos',
        tooltip: 'Videos',
        description: 'Access live and recorded video feeds',
        icon: IconVideo,
    }
} satisfies CorePlugin;
