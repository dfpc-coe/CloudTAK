import { watch } from 'vue';
import { IconNavigation, IconNavigationFilled, IconRoute } from '@tabler/icons-vue';
import router from '../../router.ts';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { CorePlugin } from '../types.ts';
import { useMapStore } from '../../stores/map.ts';
import { useNavigationStore } from './navigation.ts';
import type { NavigationTarget } from './navigation.ts';
import type { FeatureActionContext } from '../../stores/modules/feature-actions.ts';

function target({ subject }: FeatureActionContext<'cot' | 'point' | 'entity'>): NavigationTarget {
    return subject.kind === 'cot' ? { id: subject.cot.id } : subject;
}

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

        api.feature.actions.add({
            key: 'navigate',
            order: 250,
            subjects: ['cot', 'point', 'entity'],
            toolbar: {
                active: (ctx) => useNavigationStore().isTarget(target(ctx)),
                activeIcon: IconNavigationFilled,
                activeColor: 'var(--tblr-blue)'
            },
            label: (ctx) => useNavigationStore().isTarget(target(ctx)) ? 'End Navigation' : 'Navigate',
            icon: IconNavigation,
            visible: ({ subject }) => subject.kind !== 'cot' || subject.cot.is_route || subject.cot.geometry.type === 'Point',
            onClick: (ctx) => useNavigationStore().toggle(target(ctx))
        });

        api.feature.actions.add({
            key: 'route-new',
            order: 260,
            subjects: ['point'],
            toolbar: true,
            label: 'Create Route',
            icon: IconRoute,
            onClick: ({ subject }) => router.push(`/menu/routes/new?end=${subject.coordinates[0]},${subject.coordinates[1]}`)
        });

        api.feature.actions.add({
            key: 'route-convert',
            order: 700,
            subjects: ['cot'],
            menu: true,
            label: 'Convert to Route',
            icon: IconRoute,
            visible: ({ subject }) => subject.cot.geometry.type === 'LineString' && !subject.cot.is_route,
            onClick: ({ subject }) => subject.cot.toRoute()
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
