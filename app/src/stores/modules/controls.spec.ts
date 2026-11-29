import { describe, it, expect } from 'vitest';
import { ref } from 'vue';
import ControlManager from './controls.ts';
import type { ControlConfig } from './controls.ts';

function control(key: string, opts: Partial<ControlConfig> = {}): ControlConfig {
    return { key, icon: {}, title: key, onClick: () => undefined, ...opts };
}

function layout(manager: ControlManager): Record<string, string[]> {
    return Object.fromEntries(manager.groups.value.map((group) => [group.key, group.controls.map((c) => c.key)]));
}

describe('ControlManager.groups', () => {
    it('puts controls without a group in the shared plugins panel after the map panel', () => {
        const manager = new ControlManager();
        manager.addControl(control('a'));
        manager.addControl(control('search', { group: 'map', order: 100 }));
        manager.addControl(control('b'));

        expect(manager.groups.value.map((group) => group.key)).toEqual(['map', 'plugins']);
        expect(layout(manager)).toEqual({ map: ['search'], plugins: ['a', 'b'] });
    });

    it('draws each named group as its own panel at the position of its first control', () => {
        const manager = new ControlManager();
        manager.addControl(control('search', { group: 'map', order: 100 }));
        manager.addControl(control('terrain', { group: 'map', order: 600 }));
        manager.addControl(control('shared'));
        manager.addControl(control('cbrn', { group: 'cbrn', order: 50 }));
        manager.addControl(control('joined', { group: 'map', order: 150 }));

        expect(manager.groups.value.map((group) => group.key)).toEqual(['cbrn', 'map', 'plugins']);
        expect(layout(manager).map).toEqual(['search', 'joined', 'terrain']);
    });

    it('follows reactive options and drops a group with no visible controls', () => {
        const visible = ref(false);
        const badge = ref<{ label: string } | undefined>();
        const active = ref(false);

        const manager = new ControlManager();
        manager.addControl(control('status', {
            visible,
            badge,
            active,
            title: () => active.value ? 'On' : 'Off'
        }));

        expect(manager.groups.value).toEqual([]);

        visible.value = true;
        expect(manager.groups.value[0].controls[0]).toMatchObject({ title: 'Off', color: undefined, badge: undefined });

        active.value = true;
        badge.value = { label: 'Alarm' };
        expect(manager.groups.value[0].controls[0]).toMatchObject({ title: 'On', color: '#1E90FF', badge: { label: 'Alarm' } });
    });

    it('replaces a control in place, keeping its order', () => {
        const manager = new ControlManager();
        manager.addControl(control('a', { order: 100 }));
        manager.addControl(control('b', { order: 200 }));
        manager.addControl(control('a', { title: 'Replaced' }));

        expect(layout(manager).plugins).toEqual(['a', 'b']);
        expect(manager.groups.value[0].controls[0].title).toBe('Replaced');
    });

    it('restores a sealed control when its replacement is removed', () => {
        const manager = new ControlManager();
        manager.addControl(control('search', { group: 'map', order: 100 }));
        manager.seal();

        manager.addControl(control('search', { group: 'map', title: 'Plugin Search' }));
        manager.addControl(control('extra'));
        expect(manager.groups.value[0].controls[0].title).toBe('Plugin Search');

        manager.removeControl('search');
        manager.removeControl('extra');
        expect(layout(manager)).toEqual({ map: ['search'] });
        expect(manager.groups.value[0].controls[0].title).toBe('search');
    });
});
