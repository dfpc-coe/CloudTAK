import { IconMapPin } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'features',
            name: 'home-menu-features',
            component: () => import('./MenuFeatures.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'features/events',
            name: 'home-menu-features-events',
            component: () => import('./MenuFeaturesEvents.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'features/devices',
            name: 'home-menu-features-devices',
            component: () => import('./MenuFeaturesDevices.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'features/deleted',
            name: 'home-menu-features-deleted',
            component: () => import('./MenuFeaturesDeleted.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'feature',
            name: 'home-menu-feature',
            component: () => import('./MenuFeatView.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'devices',
            redirect: { name: 'home-menu-features-devices' }
        }, 'home-menu');

        api.menu.add({
            key: 'features',
            order: 100,
            label: 'Features',
            route: '/menu/features',
            tooltip: 'Features',
            description: 'Saved features, events, and devices',
            icon: IconMapPin,
        });
    }
} satisfies CorePlugin;
