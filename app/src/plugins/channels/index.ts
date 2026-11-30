import { IconAffiliate } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'channels',
            name: 'home-menu-channels',
            component: () => import('./MenuChannels.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'channels',
            order: 700,
            label: 'Channels',
            route: '/menu/channels',
            tooltip: 'Channels',
            description: 'Join and manage Data Channels',
            icon: IconAffiliate,
        });
    }
} satisfies CorePlugin;
