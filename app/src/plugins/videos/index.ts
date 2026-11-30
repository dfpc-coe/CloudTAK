import { IconVideo } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'videos',
            name: 'home-menu-videos',
            component: () => import('./MenuVideos.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'videos/remote/:connectionid',
            name: 'home-menu-videos-remote-new',
            component: () => import('./MenuVideosRemote.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'videos',
            order: 800,
            label: 'Videos',
            route: '/menu/videos',
            tooltip: 'Videos',
            description: 'Access live and recorded video feeds',
            icon: IconVideo,
        });
    }
} satisfies CorePlugin;
