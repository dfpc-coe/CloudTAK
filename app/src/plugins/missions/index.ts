import { IconCloudPin } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'missions',
        label: 'Data Sync',
        route: '/menu/missions',
        tooltip: 'Data Sync',
        description: 'Real-Time Datasets',
        icon: IconCloudPin,
    },
    routes: [{
        path: 'missions',
        name: 'home-menu-missions',
        component: () => import('../../components/CloudTAK/Menu/MenuMissions.vue')
    },{
        path: 'missions/new',
        name: 'home-menu-missions-new',
        component: () => import('../../components/CloudTAK/Menu/MenuMissionNew.vue')
    },{
        path: 'missions/:mission',
        name: 'home-menu-mission',
        component: () => import('../../components/CloudTAK/Menu/MenuMission.vue'),
        children: [{
            path: '',
            name: 'home-menu-mission-default',
            redirect: () => {
                return { name: 'home-menu-mission-info' };
            }
        },{
            path: 'info',
            name: 'home-menu-mission-info',
            component: () => import('../../components/CloudTAK/Menu/Mission/MissionInfo.vue')
        },{
            path: 'users',
            name: 'home-menu-mission-users',
            component: () => import('../../components/CloudTAK/Menu/Mission/MissionUsers.vue')
        },{
            path: 'layers',
            name: 'home-menu-mission-layers',
            component: () => import('../../components/CloudTAK/Menu/Mission/MissionLayers.vue')
        },{
            path: 'contents',
            name: 'home-menu-mission-contents',
            component: () => import('../../components/CloudTAK/Menu/Mission/MissionContents.vue')
        },{
            path: 'changes',
            name: 'home-menu-mission-changes',
            component: () => import('../../components/CloudTAK/Menu/Mission/MissionChanges.vue')
        },{
            path: 'logs',
            name: 'home-menu-mission-logs',
            component: () => import('../../components/CloudTAK/Menu/Mission/MissionLogs.vue')
        },{
            path: 'chats',
            name: 'home-menu-mission-chats',
            component: () => import('../../components/CloudTAK/Menu/Mission/MissionChats.vue')
        }]
    }]
} satisfies CorePlugin;
