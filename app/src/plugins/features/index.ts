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
        component: () => import('./MenuFeatures.vue')
    },{
        path: 'features/events',
        name: 'home-menu-features-events',
        component: () => import('./MenuFeaturesEvents.vue')
    },{
        path: 'features/devices',
        name: 'home-menu-features-devices',
        component: () => import('./MenuFeaturesDevices.vue')
    },{
        path: 'features/deleted',
        name: 'home-menu-features-deleted',
        component: () => import('./MenuFeaturesDeleted.vue')
    },{
        path: 'feature',
        name: 'home-menu-feature',
        component: () => import('./MenuFeatView.vue')
    },{
        path: 'devices',
        redirect: { name: 'home-menu-features-devices' }
    }]
} satisfies CorePlugin;
