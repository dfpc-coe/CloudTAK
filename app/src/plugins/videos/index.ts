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
        component: () => import('../../components/CloudTAK/Menu/MenuVideos.vue')
    },{
        path: 'videos/remote/:connectionid',
        name: 'home-menu-videos-remote-new',
        component: () => import('../../components/CloudTAK/Menu/MenuVideosRemote.vue')
    }]
} satisfies CorePlugin;
