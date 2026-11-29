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
    },
    routes: [{
        path: 'videos',
        name: 'home-menu-videos',
        component: () => import('./MenuVideos.vue')
    },{
        path: 'videos/remote/:connectionid',
        name: 'home-menu-videos-remote-new',
        component: () => import('./MenuVideosRemote.vue')
    }]
} satisfies CorePlugin;
