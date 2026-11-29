import { IconMapPin } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'features',
        label: 'Features',
        route: '/menu/features',
        tooltip: 'Features',
        description: 'Saved features, events, and devices',
        icon: IconMapPin,
    },
    routes: [{
        path: 'features',
        name: 'home-menu-features',
        component: () => import('../../components/CloudTAK/Menu/MenuFeatures.vue')
    },{
        path: 'features/events',
        name: 'home-menu-features-events',
        component: () => import('../../components/CloudTAK/Menu/MenuFeaturesEvents.vue')
    },{
        path: 'features/devices',
        name: 'home-menu-features-devices',
        component: () => import('../../components/CloudTAK/Menu/MenuFeaturesDevices.vue')
    },{
        path: 'features/deleted',
        name: 'home-menu-features-deleted',
        component: () => import('../../components/CloudTAK/Menu/MenuFeaturesDeleted.vue')
    },{
        path: 'feature',
        name: 'home-menu-feature',
        component: () => import('../../components/CloudTAK/Menu/MenuFeatView.vue')
    },{
        path: 'devices',
        redirect: { name: 'home-menu-features-devices' }
    }]
} satisfies CorePlugin;
