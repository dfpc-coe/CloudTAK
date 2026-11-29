import { IconFiles } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'files',
        label: 'Files',
        route: '/menu/files',
        tooltip: 'Files',
        description: 'Browse your uploaded and offline files',
        icon: IconFiles,
    }
} satisfies CorePlugin;
