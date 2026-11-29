import { IconPhoto } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'iconsets',
        label: 'Iconsets',
        route: '/menu/iconsets',
        tooltip: 'Iconsets',
        description: 'Customize Icons',
        icon: IconPhoto,
    }
} satisfies CorePlugin;
