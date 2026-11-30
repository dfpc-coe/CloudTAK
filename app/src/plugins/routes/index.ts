import { watch } from 'vue';
import { IconRoute } from '@tabler/icons-vue';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { CorePlugin } from '../types.ts';
import { useMapStore } from '../../stores/map.ts';
import { useNavigationStore } from './navigation.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'routes',
            name: 'home-menu-routes',
            component: () => import('./MenuRoutes.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'routes/new',
            name: 'home-menu-routes-new',
            component: () => import('./MenuRoutesNew.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'routes',
            order: 1000,
            label: 'Routes',
            route: '/menu/routes',
            tooltip: 'Routes',
            description: 'Plan and manage route overlays',
            icon: IconRoute,
        });

        const mapStore = useMapStore();

        watch(() => mapStore._map as MapLibreMap | undefined, (map) => {
            const navigation = useNavigationStore();

            navigation.detach();

            if (map) {
                navigation.attach(map).catch((err: unknown) => {
                    console.error('Failed to restore navigation', err);
                });
            }
        });

        watch(() => [mapStore.location, mapStore.gpsCoordinates], () => {
            useNavigationStore().syncLocation();
        });
    }
} satisfies CorePlugin;
