import { IconAngle, IconLockAccess, IconMinus, IconMountain, IconPlus, IconSearch } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';
import { useMapStore } from '../../stores/map.ts';
import { useAppStore } from '../../stores/app.ts';
import { CONTROL_GROUP_MAP } from '../../stores/modules/controls.ts';
import CompassIcon from './CompassIcon.vue';

function displayZoom(): boolean {
    const mapStore = useMapStore();
    if (mapStore.zoom === 'conditional') return !useAppStore().isMobileDetected;
    return mapStore.zoom === 'always';
}

export default {
    install(api) {
        api.controls.add({
            key: 'search',
            group: CONTROL_GROUP_MAP,
            order: 100,
            icon: IconSearch,
            title: 'Search Button',
            active: () => useMapStore().searchShown,
            onClick: () => {
                const mapStore = useMapStore();
                mapStore.searchShown = !mapStore.searchShown;
            }
        });

        api.controls.add({
            key: 'compass',
            group: CONTROL_GROUP_MAP,
            order: 200,
            icon: CompassIcon,
            title: () => useMapStore().userOrientationMode ? 'Orient North' : 'Snap to North',
            label: () => {
                const mapStore = useMapStore();
                if (mapStore.userOrientationMode || mapStore.bearing === 0) return undefined;

                return mapStore.bearing < 0
                    ? Math.round(mapStore.bearing * -1) + '°'
                    : Math.round(360 - mapStore.bearing) + '°';
            },
            onClick: () => useMapStore().toggleCompass()
        });

        api.controls.add({
            key: 'pitch',
            group: CONTROL_GROUP_MAP,
            order: 300,
            icon: IconAngle,
            title: 'Snap Flat',
            label: () => Math.round(useMapStore().pitch) + '°',
            visible: () => useMapStore().pitch !== 0,
            onClick: () => { useMapStore().map.setPitch(0); }
        });

        api.controls.add({
            key: 'zoom-in',
            group: CONTROL_GROUP_MAP,
            order: 400,
            icon: IconPlus,
            title: 'Zoom In Button',
            visible: displayZoom,
            onClick: () => {
                const map = useMapStore().map;
                map.setZoom(map.getZoom() + 1);
            }
        });

        api.controls.add({
            key: 'zoom-out',
            group: CONTROL_GROUP_MAP,
            order: 500,
            icon: IconMinus,
            title: 'Zoom Out Button',
            visible: displayZoom,
            onClick: () => {
                const map = useMapStore().map;
                map.setZoom(map.getZoom() - 1);
            }
        });

        api.controls.add({
            key: 'terrain',
            group: CONTROL_GROUP_MAP,
            order: 600,
            icon: IconMountain,
            title: () => useMapStore().terrainEnabled ? 'Disable 3D Terrain' : 'Enable 3D Terrain',
            active: () => useMapStore().terrainEnabled,
            visible: () => !!useMapStore().terrainOverlay(),
            onClick: () => useMapStore().toggleTerrain()
        });

        api.controls.add({
            key: 'lock',
            group: CONTROL_GROUP_MAP,
            order: 700,
            icon: IconLockAccess,
            title: 'Map is locked to marker - Click to Unlock',
            color: 'red',
            visible: () => {
                const mapStore = useMapStore();
                return mapStore.locked.length >= (mapStore.radial.cot ? 2 : 1);
            },
            onClick: () => {
                const mapStore = useMapStore();
                mapStore.locked.splice(0, mapStore.locked.length);
            }
        });
    }
} satisfies CorePlugin;
