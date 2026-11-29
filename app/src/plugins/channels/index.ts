import { IconAffiliate } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'channels',
        label: 'Channels',
        route: '/menu/channels',
        tooltip: 'Channels',
        description: 'Join and manage Data Channels',
        icon: IconAffiliate,
    },
    routes: [{
        path: 'channels',
        name: 'home-menu-channels',
        component: () => import('../../components/CloudTAK/Menu/MenuChannels.vue')
    }]
} satisfies CorePlugin;
