import { defineAsyncComponent } from 'vue';
import { IconBroadcast, IconMovie, IconPlayerPlay, IconVideo } from '@tabler/icons-vue';
import router from '../../router.ts';
import { CONTROL_GROUP_MAP } from '../../stores/modules/controls.ts';
import { useFloatStore } from '../../stores/float.ts';
import { useLivestreamStore } from './livestream.ts';
import type { CorePlugin } from '../types.ts';

const PropertyVideo = defineAsyncComponent(() => import('./PropertyVideo.vue'));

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

        api.routes.add({
            path: 'videos/live',
            name: 'home-menu-videos-live',
            component: () => import('./MenuVideosLive.vue')
        }, 'home-menu');

        api.controls.add({
            key: 'livestream',
            group: CONTROL_GROUP_MAP,
            order: 800,
            icon: IconBroadcast,
            title: 'You are streaming live video',
            label: 'LIVE',
            color: '#d63939',
            visible: () => useLivestreamStore().active,
            onClick: () => { void router.push('/menu/videos/live'); }
        });

        api.feature.actions.add({
            key: 'play',
            order: 400,
            subjects: ['cot'],
            radial: true,
            toolbar: true,
            label: (ctx) => ctx.surface === 'radial' ? 'Play' : 'View Video Stream',
            icon: IconPlayerPlay,
            visible: ({ subject }) => !!subject.cot.properties.video?.url,
            onClick: ({ subject }) => useFloatStore().addCOT(subject.cot.id)
        });

        api.cot.sections.add({
            key: 'video',
            order: 600,
            component: PropertyVideo,
            visible: (cot) => cot.properties.video !== undefined,
            add: {
                label: 'Add Video',
                icon: IconMovie,
                property: 'video',
                value: () => ({ url: '' })
            }
        });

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
