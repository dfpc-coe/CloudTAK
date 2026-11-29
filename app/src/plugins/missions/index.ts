import { IconCloudPin } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'missions',
            name: 'home-menu-missions',
            component: () => import('./MenuMissions.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'missions/new',
            name: 'home-menu-missions-new',
            component: () => import('./MenuMissionNew.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'missions/:mission',
            name: 'home-menu-mission',
            component: () => import('./MenuMission.vue'),
            children: [{
                path: '',
                name: 'home-menu-mission-default',
                redirect: () => {
                    return { name: 'home-menu-mission-info' };
                }
            },{
                path: 'info',
                name: 'home-menu-mission-info',
                component: () => import('./MissionInfo.vue')
            },{
                path: 'users',
                name: 'home-menu-mission-users',
                component: () => import('./MissionUsers.vue')
            },{
                path: 'layers',
                name: 'home-menu-mission-layers',
                component: () => import('./MissionLayers.vue')
            },{
                path: 'contents',
                name: 'home-menu-mission-contents',
                component: () => import('./MissionContents.vue')
            },{
                path: 'changes',
                name: 'home-menu-mission-changes',
                component: () => import('./MissionChanges.vue')
            },{
                path: 'logs',
                name: 'home-menu-mission-logs',
                component: () => import('./MissionLogs.vue')
            },{
                path: 'chats',
                name: 'home-menu-mission-chats',
                component: () => import('./MissionChats.vue')
            }]
        }, 'home-menu');

        api.menu.add({
            key: 'missions',
            order: 500,
            label: 'Data Sync',
            route: '/menu/missions',
            tooltip: 'Data Sync',
            description: 'Real-Time Datasets',
            icon: IconCloudPin,
        });
    }
} satisfies CorePlugin;
