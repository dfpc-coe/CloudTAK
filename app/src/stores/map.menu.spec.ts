import { describe, it, expect } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useMapStore } from './map.ts';

describe('mapStore.menu', () => {
    it('is available before the map loads and keeps its items across a reset', () => {
        setActivePinia(createPinia());
        const mapStore = useMapStore();

        mapStore.menu.addMenuItem({
            key: 'kept',
            label: 'Kept',
            route: 'kept',
            tooltip: 'Kept',
            icon: { render: () => null }
        });

        mapStore.$reset();

        expect(mapStore.menu.items.value.map((item) => item.key)).toContain('kept');
    });
});
