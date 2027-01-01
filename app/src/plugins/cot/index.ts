import { defineAsyncComponent, markRaw } from 'vue';
import turfOrthogonalize from '@turf/orthogonalize';
import {
    IconBorderCornerSquare,
    IconClipboard,
    IconCopy,
    IconFence,
    IconGitFork,
    IconLink,
    IconListDetails,
    IconLock,
    IconLockOpen,
    IconLockPin,
    IconPaperclip,
    IconPencil,
    IconPencilPlus,
    IconScissors,
    IconTrash,
} from '@tabler/icons-vue';
import router from '../../router.ts';
import type { CorePlugin } from '../types.ts';
import { OriginMode } from '../../base/cot.ts';
import { useMapStore } from '../../stores/map.ts';
import { useFloatStore } from '../../stores/float.ts';
import { clipboardReadAccess, readFeatureFromClipboard } from '../../stores/device/clipboard.ts';
import { canCutOverlayFeature, cutOverlayFeature } from '../../components/CloudTAK/util/featureCut.ts';
import { IconBuffer, isLocked, toggleLock, remove, copy, split, create, paste } from './actions.ts';

const BufferInput = defineAsyncComponent(() => import('./BufferInput.vue'));
const PropertyAttachments = defineAsyncComponent(() => import('./PropertyAttachments.vue'));
const PropertyGeofence = defineAsyncComponent(() => import('./PropertyGeofence.vue'));
const PropertyLinks = defineAsyncComponent(() => import('./PropertyLinks.vue'));
const PropertyMetadata = defineAsyncComponent(() => import('./PropertyMetadata.vue'));

export default {
    install(api) {
        api.feature.actions.add({
            key: 'edit',
            order: 100,
            subjects: ['cot'],
            radial: true,
            menu: true,
            label: (ctx) => ctx.surface === 'radial' ? 'Edit' : 'Edit Geometry',
            icon: IconPencil,
            visible: ({ surface, subject }) => subject.editable && (
                surface !== 'radial' || (!subject.cot.is_skittle && !subject.cot.is_machine_generated)
            ),
            onClick: ({ subject }) => useMapStore().draw.edit(subject.cot)
        });

        api.feature.actions.add({
            key: 'delete',
            order: 200,
            subjects: ['cot'],
            radial: { danger: true },
            label: 'Delete',
            icon: IconTrash,
            visible: ({ subject }) => subject.editable,
            onClick: remove
        });

        api.feature.actions.add({
            key: 'lock-on',
            order: 300,
            subjects: ['cot'],
            radial: true,
            label: 'Lock On',
            icon: IconLockPin,
            visible: ({ subject }) => subject.cot.origin.mode === OriginMode.CONNECTION && subject.cot.geometry.type === 'Point',
            onClick: ({ subject }) => { useMapStore().locked.push(subject.cot.id); }
        });

        api.feature.actions.add({
            key: 'lock',
            order: 300,
            subjects: ['cot'],
            toolbar: { active: isLocked, activeIcon: IconLock },
            label: (ctx) => isLocked(ctx) ? 'Unlock' : 'Lock On',
            icon: IconLockOpen,
            visible: ({ subject }) => subject.cot.geometry.type === 'Point',
            onClick: toggleLock
        });

        api.feature.actions.add({
            key: 'geometry-change',
            order: 500,
            subjects: ['cot'],
            radial: true,
            label: 'Transform',
            icon: IconGitFork
        });

        api.feature.actions.add({
            key: 'geometry-split',
            order: 510,
            subjects: ['cot'],
            radial: { parent: 'geometry-change' },
            label: 'Split',
            icon: IconScissors,
            visible: ({ subject }) => subject.cot.geometry.type === 'LineString',
            onClick: split
        });

        api.feature.actions.add({
            key: 'geometry-buffer',
            order: 520,
            subjects: ['cot'],
            radial: { parent: 'geometry-change' },
            menu: true,
            label: 'Buffer',
            icon: IconBuffer,
            visible: ({ subject }) => subject.cot.geometry.type !== 'GeometryCollection',
            onClick: ({ subject }) => {
                useFloatStore().add({
                    uid: 'geometry-buffer',
                    component: BufferInput,
                    config: { cotId: subject.cot.id }
                });
            }
        });

        api.feature.actions.add({
            key: 'copy',
            order: 530,
            subjects: ['cot'],
            radial: { parent: 'geometry-change' },
            label: 'Copy',
            icon: IconCopy,
            onClick: copy
        });

        api.feature.actions.add({
            key: 'orthogonalize',
            order: 600,
            subjects: ['cot'],
            menu: true,
            label: 'Orthogonalize',
            icon: IconBorderCornerSquare,
            visible: ({ subject }) => {
                const { geometry, properties } = subject.cot;
                return subject.editable && geometry.type === 'Polygon' && !properties.shape?.ellipse;
            },
            onClick: ({ subject }) => {
                const geometry = subject.cot.geometry;
                if (geometry.type !== 'Polygon') return;
                return subject.cot.update({ geometry: turfOrthogonalize(geometry) });
            }
        });

        api.feature.actions.add({
            key: 'view',
            order: 900,
            subjects: ['cot', 'feature'],
            radial: true,
            label: 'Details',
            icon: IconListDetails,
            onClick: ({ subject }) => {
                if (subject.kind === 'cot') return router.push(`/cot/${subject.cot.id}`);

                useMapStore().viewedFeature = markRaw(subject.feature);
                return router.push('/menu/feature');
            }
        });

        api.feature.actions.add({
            key: 'cut',
            order: 100,
            subjects: ['feature'],
            radial: true,
            label: 'Cut',
            icon: IconScissors,
            visible: ({ subject }) => canCutOverlayFeature(subject.feature),
            onClick: ({ subject }) => cutOverlayFeature(useMapStore(), subject.feature)
        });

        api.feature.actions.add({
            key: 'new',
            order: 100,
            subjects: ['point'],
            radial: true,
            label: 'New',
            icon: IconPencilPlus,
            visible: ({ subject }) => !!subject.feature,
            onClick: create
        });

        api.feature.actions.add({
            key: 'paste',
            order: 200,
            subjects: ['point'],
            radial: true,
            label: 'Paste',
            icon: IconClipboard,
            // Reading the clipboard under 'prompt' access raises browser UI
            // over the radial menu, so the check is left to the paste itself
            visible: async () => {
                const access = await clipboardReadAccess();
                return access === 'granted' ? !!await readFeatureFromClipboard() : access === 'prompt';
            },
            onClick: paste
        });

        api.cot.sections.add({
            key: 'attachments',
            order: 300,
            component: PropertyAttachments,
            visible: (cot) => !cot.properties.contact,
            props: ({ cot, subscription }) => ({
                modelValue: cot.properties.attachments || [],
                subscription,
                edit: !cot.is_machine_generated,
                'onUpdate:modelValue': (hashes: string[]) => {
                    cot.properties.attachments = hashes;
                    void cot.update({});
                }
            }),
            add: {
                label: 'Add Attachment',
                icon: IconPaperclip,
                property: 'attachments',
                value: () => []
            }
        });

        api.cot.sections.add({
            key: 'geofence',
            order: 400,
            component: PropertyGeofence,
            visible: (cot) => !!cot.properties.geofence,
            props: ({ cot }) => ({ geofence: cot.properties.geofence }),
            add: {
                label: 'Add Geofence',
                icon: IconFence,
                property: 'geofence',
                value: () => ({ elevationMonitored: false, tracking: false }),
                visible: (cot) => cot.geometry.type === 'Polygon'
            }
        });

        api.cot.sections.add({
            key: 'links',
            order: 500,
            component: PropertyLinks,
            visible: (cot) => !!cot.properties.links,
            props: ({ cot, editable }) => ({ cot, edit: editable }),
            add: {
                label: 'Add External Links',
                icon: IconLink,
                property: 'links',
                value: () => []
            }
        });

        api.cot.sections.add({
            key: 'metadata',
            order: 1100,
            component: PropertyMetadata,
            visible: (cot) => !!cot.properties.takv && Object.keys(cot.properties.takv).length > 0
        });
    }
} satisfies CorePlugin;
