import { describe, it, expect } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { featureActions, resolveFeatureActions, useFeatureActions } from './feature-actions.ts';
import type { FeatureSubject } from './feature-actions.ts';

const icon = {};
const activeIcon = {};

const point: FeatureSubject = { kind: 'point', coordinates: [0, 0] };
const entity: FeatureSubject = { kind: 'entity', id: 'a', coordinates: [0, 0] };

describe('resolveFeatureActions', () => {
    it('offers the visible actions of a surface and subject in order, resolved against the context', async () => {
        const clicked: string[] = [];

        featureActions.add({ key: 'group', order: 200, subjects: ['point'], radial: { danger: true }, label: 'Group', icon });
        featureActions.add({ key: 'entity', order: 50, subjects: ['entity'], radial: true, label: 'Entity', icon });
        featureActions.add({ key: 'hidden', order: 60, subjects: ['point'], radial: true, label: 'Hidden', icon, visible: async () => false });
        featureActions.add({
            key: 'early',
            order: 100,
            subjects: ['point', 'entity'],
            radial: { parent: 'group' },
            toolbar: { active: (ctx) => ctx.subject.kind === 'point', activeIcon, activeColor: 'blue' },
            label: (ctx) => ctx.surface,
            icon,
            visible: async () => true,
            onClick: (ctx) => clicked.push(ctx.surface)
        });

        const radial = await resolveFeatureActions({ surface: 'radial', subject: point });

        expect(radial.map((action) => action.key)).toEqual(['early', 'group']);
        expect(radial[0]).toMatchObject({ label: 'radial', icon, color: undefined, parent: 'group' });
        expect(radial[1]).toMatchObject({ danger: true, onClick: undefined });

        radial[0].onClick?.();
        expect(clicked).toEqual(['radial']);

        const toolbar = await resolveFeatureActions({ surface: 'toolbar', subject: point });
        expect(toolbar).toHaveLength(1);
        expect(toolbar[0]).toMatchObject({ label: 'toolbar', icon: activeIcon, color: 'blue', parent: undefined });

        const idle = await resolveFeatureActions({ surface: 'toolbar', subject: entity });
        expect(idle[0]).toMatchObject({ icon, color: undefined });

        expect(await resolveFeatureActions({ surface: 'menu', subject: point })).toEqual([]);
    });

    it('restores a sealed action when its replacement is removed', async () => {
        featureActions.seal();
        featureActions.add({ key: 'group', order: 200, subjects: ['point'], radial: true, label: 'Replaced', icon });
        featureActions.add({ key: 'plugin', order: 300, subjects: ['point'], radial: true, label: 'Plugin', icon });

        const labels = async () => (await resolveFeatureActions({ surface: 'radial', subject: point })).map((action) => action.label);

        expect(await labels()).toEqual(['radial', 'Replaced', 'Plugin']);

        featureActions.remove('group');
        featureActions.remove('plugin');

        expect(await labels()).toEqual(['radial', 'Group']);
    });

    it('follows the subject and the registry', async () => {
        const subject = ref<FeatureSubject | undefined>();
        const scope = effectScope();
        const actions = scope.run(() => useFeatureActions('radial', () => subject.value))!;
        const settle = async () => { await nextTick(); await Promise.resolve(); await Promise.resolve(); };

        await settle();
        expect(actions.value).toEqual([]);

        subject.value = entity;
        await settle();
        expect(actions.value.map((action) => action.key)).toEqual(['entity', 'early']);

        featureActions.add({ key: 'added', order: 10, subjects: ['entity'], radial: true, label: 'Added', icon });
        await settle();
        expect(actions.value.map((action) => action.key)).toEqual(['added', 'entity', 'early']);

        subject.value = undefined;
        await settle();
        expect(actions.value).toEqual([]);

        scope.stop();
    });
});
