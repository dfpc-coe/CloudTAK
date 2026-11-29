<template>
    <MenuTemplate
        name='Mission Layers'
        :zindex='0'
        :back='false'
        :border='false'
        :standalone='false'
    >
        <template #buttons>
            <TablerIconButton
                v-if='!createLayer && !loading && writable'
                title='New Mission Layer'
                :size='24'
                @click='createLayer = true'
            >
                <IconFolderPlus
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerRefreshButton
                :loading='loading'
                @click='refresh'
            />
        </template>

        <div class='col-12'>
            <TablerLoading
                v-if='loading'
                class='mx-2'
                desc='Loading Layers...'
            />
            <template v-else>
                <div
                    v-if='createLayer'
                    class='col-12 px-2 pb-4'
                >
                    <MissionLayerCreate
                        :subscription='props.subscription'
                        @layer='refresh'
                        @cancel='createLayer = false'
                    />
                </div>
                <div
                    v-if='editLayer'
                    class='col-12 px-2 pb-4'
                >
                    <MissionLayerEdit
                        :subscription='props.subscription'
                        :layer='editLayer'
                        @layer='refresh'
                        @cancel='editLayer = undefined'
                    />
                </div>

                <TablerAlert
                    v-if='error'
                    class='mx-2'
                    :err='error'
                />

                <div
                    v-if='pendingCount'
                    class='d-flex align-items-center py-2 px-2 mt-2 mx-2 rounded cloudtak-accent'
                >
                    <IconCloudOff
                        :size='24'
                        stroke='1'
                        class='flex-shrink-0'
                    />
                    <span
                        class='mx-2'
                        v-text='pendingLabel'
                    />
                    <div class='ms-auto flex-shrink-0'>
                        <TablerLoading
                            v-if='pushing'
                            :inline='true'
                        />
                        <TablerIconButton
                            v-else
                            title='Retry Sync'
                            @click='push'
                        >
                            <IconCloudUpload
                                :size='20'
                                stroke='1'
                            />
                        </TablerIconButton>
                    </div>
                </div>

                <div class='px-2 pt-2'>
                    <SearchSortFilter
                        v-model='featureSearch'
                        v-model:sort='sort'
                        :sort-options='sortOptions'
                        placeholder='Search features by callsign...'
                    >
                        <template #sort-icon>
                            <component
                                :is='sortTypeIcon'
                                :size='20'
                                stroke='1'
                            />
                            <component
                                :is='sortDirectionIcon'
                                :size='20'
                                stroke='1'
                            />
                        </template>
                    </SearchSortFilter>
                </div>

                <template v-if='featureSearch.trim()'>
                    <TablerNone
                        v-if='!searchResults.length'
                        :create='false'
                        :compact='true'
                        label='No matching features'
                    />
                    <div
                        v-else
                        class='mt-2'
                    >
                        <FeatureRow
                            v-for='feat of searchResults'
                            :key='feat.id'
                            :delete-button='writable'
                            :info-button='true'
                            :visibility-toggle='true'
                            :feature='feat'
                            :error='pending.has(feat.id)'
                        />
                    </div>
                </template>
                <template v-else>
                    <div class='px-2 py-2'>
                        <PathBreadcrumb
                            :segments='crumbNames'
                            :droppable='writable'
                            @navigate='navigateToDepth'
                            @segment-drop='onBreadcrumbDrop'
                        />
                    </div>

                    <TablerNone
                        v-if='!currentFolders.length && !currentItems.length'
                        :create='false'
                        :compact='true'
                        :label='pathStack.length ? "Folder is empty" : "No Layers"'
                    />
                    <template v-else>
                        <PathBrowser
                            v-if='currentFolders.length'
                            :nodes='currentFolders'
                            :renamable='writable'
                            :deletable='writable'
                            :visibility-toggle='true'
                            :is-node-hidden='isMissionFolderHidden'
                            @navigate='navigateToFolder'
                            @delete='deleteLayer'
                            @rename='openEdit'
                            @folder-drop='onFolderDrop'
                            @toggle-visibility='toggleMissionFolderVisibility'
                        />
                        <div
                            ref='sortableItemsRef'
                            class='mt-2'
                        >
                            <FeatureRow
                                v-for='feat of currentItems'
                                :key='feat.id'
                                :delete-button='writable'
                                :info-button='true'
                                :grip-handle='writable'
                                :visibility-toggle='true'
                                :feature='feat'
                                :error='pending.has(feat.id)'
                            />
                        </div>
                    </template>
                </template>
            </template>
        </div>
    </MenuTemplate>
</template>

<script setup lang='ts'>
import { ref, computed, watch, useTemplateRef, onBeforeUnmount } from 'vue';
import { liveQuery } from '../../database.ts';
import { useObservable } from '@vueuse/rxjs';
import { from } from 'rxjs';
import Sortable from 'sortablejs';
import {
    IconClock,
    IconArrowUp,
    IconArrowDown,
    IconCloudOff,
    IconLetterCase,
    IconCloudUpload,
    IconFolderPlus,
} from '@tabler/icons-vue';
import {
    TablerNone,
    TablerAlert,
    TablerLoading,
    TablerIconButton,
    TablerRefreshButton,
} from '@tak-ps/vue-tabler';
import type {
    Feature,
    MissionLayer
} from '../../types.ts';
import type { PathNode } from '../../utils/path-manager.ts';
import PathManager from '../../utils/path-manager.ts';
import { FeatureVisibility } from '../../stores/modules/feature-visibility.ts';
import Subscription from '../../base/subscription.ts';
import type { DBSubscriptionFeature } from '../../database.ts';
import MenuTemplate from '../../components/CloudTAK/util/MenuTemplate.vue';
import PathBrowser from '../../components/CloudTAK/util/PathBrowser.vue';
import PathBreadcrumb from '../../components/CloudTAK/util/PathBreadcrumb.vue';
import FeatureRow from '../../components/CloudTAK/util/FeatureRow.vue';
import SearchSortFilter from '../../components/CloudTAK/util/SearchSortFilter.vue';
import MissionLayerCreate from './MissionLayerCreate.vue';
import MissionLayerEdit from './MissionLayerEdit.vue';

const props = defineProps<{
    subscription: Subscription
}>()

const createLayer = ref(false);
const editLayer = ref<MissionLayer | undefined>();
const error = ref<Error | undefined>();
const refreshing = ref(false);
const pushing = ref(false);
const currentUid = ref<string | null>(null);
const featureSearch = ref('');
const sortOptions = ['Newest → Oldest', 'Oldest → Newest', 'Alphabetical A→Z', 'Alphabetical Z→A'];
const sort = ref('Newest → Oldest');
const pathStack = ref<Array<{ uid: string, name: string }>>([]);

const sortableItemsRef = useTemplateRef<HTMLElement>('sortableItemsRef');
const draggedId = ref<string | undefined>();

const writable = computed<boolean>(() => {
    return !!props.subscription.role
        && props.subscription.role.permissions.includes('MISSION_WRITE');
});

const featList = useObservable<Array<Feature> | undefined>(
    from(liveQuery(async () => {
        return await props.subscription.feature.list();
    }))
);

/** Local changes, including deletes, that have not been confirmed by the server */
const pendingList = useObservable<Array<DBSubscriptionFeature> | undefined>(
    from(liveQuery(async () => {
        return await props.subscription.feature.pending();
    }))
);

const layerObs = useObservable<Array<MissionLayer> | undefined>(
    from(liveQuery(async () => {
        return await props.subscription.layer.list();
    }))
);

const loading = computed<boolean>(() => {
    return refreshing.value
        || featList.value === undefined
        || layerObs.value === undefined;
});

const layers = computed<Array<MissionLayer>>(() => {
    return layerObs.value || [];
});

const feats = computed<Map<string, Feature>>(() => {
    const map = new Map<string, Feature>();
    for (const feat of featList.value || []) {
        map.set(String(feat.id), feat);
    }
    return map;
});

/** Unsynced features by id - unconfirmed deletes are no longer listed so are only counted */
const pending = computed<Map<string, DBSubscriptionFeature>>(() => {
    const map = new Map<string, DBSubscriptionFeature>();
    for (const row of pendingList.value || []) {
        if (!row.deleted) map.set(row.id, row);
    }
    return map;
});

const pendingCount = computed<number>(() => {
    return (pendingList.value || []).length;
});

const pendingLabel = computed<string>(() => {
    const deletes = pendingCount.value - pending.value.size;

    const parts: string[] = [];
    if (pending.value.size) parts.push(`${pending.value.size} ${pending.value.size === 1 ? 'feature' : 'features'}`);
    if (deletes) parts.push(`${deletes} ${deletes === 1 ? 'delete' : 'deletes'}`);

    return `${parts.join(' & ')} not synced`;
});

/** Adapt the recursive Mission Layer tree into PathBrowser's PathNode tree; a sidecar map preserves the original layer for mutation handlers. */
const tree = computed<{ nodes: PathNode<Feature>[], layerMap: Map<string, MissionLayer> }>(() => {
    const layerMap = new Map<string, MissionLayer>();

    const build = (mlayers: MissionLayer[], parentPath: string): PathNode<Feature>[] => {
        const nodes: PathNode<Feature>[] = [];

        for (const layer of mlayers) {
            if (layer.type !== 'GROUP' && layer.type !== 'UID') continue;
            if (layer.name === undefined) continue;

            layerMap.set(layer.uid, layer);

            const fullPath = parentPath === '/' ? `/${layer.name}` : `${parentPath}/${layer.name}`;

            const items = new Set<Feature>();
            if (layer.type === 'UID' && layer.uids) {
                for (const uid of layer.uids) {
                    const feat = feats.value.get(uid.data);
                    if (feat) items.add(feat);
                }
            }

            const children = layer.mission_layers
                // @ts-expect-error Due to recursive type limits this is unknown
                ? build(layer.mission_layers, fullPath)
                : [];

            nodes.push({
                id: layer.uid,
                name: layer.name,
                fullPath,
                count: items.size,
                opened: false,
                loading: false,
                children,
                items,
            });
        }

        nodes.sort((a, b) => a.name.localeCompare(b.name));

        return nodes;
    };

    return { nodes: build(layers.value, '/'), layerMap };
});

const orphanedFeats = computed<Feature[]>(() => {
    const assigned = new Set<string>();

    const collect = (mlayers: MissionLayer[]): void => {
        for (const layer of mlayers) {
            if (layer.type === 'UID' && layer.uids && layer.uids.length) {
                for (const cot of layer.uids) {
                    assigned.add(cot.data);
                }
            }

            if (layer.mission_layers) {
                // @ts-expect-error Due to recursive type limits this is unknown
                collect(layer.mission_layers);
            }
        }
    };

    collect(layers.value);

    const result: Feature[] = [];
    for (const [id, feat] of feats.value) {
        if (!assigned.has(id)) result.push(feat);
    }

    return result;
});

const sortTypeIcon = computed(() => sort.value.startsWith('Alphabetical') ? IconLetterCase : IconClock);
const sortDirectionIcon = computed(() => (sort.value === 'Oldest → Newest' || sort.value === 'Alphabetical A→Z') ? IconArrowUp : IconArrowDown);

function sortFeatures(features: Feature[]): Feature[] {
    const time = (feat: Feature): number => feat.properties.time ? new Date(feat.properties.time).getTime() : 0;
    const callsign = (feat: Feature): string => (feat.properties.callsign ?? '').toLowerCase();

    if (sort.value === 'Oldest → Newest') {
        return features.sort((a, b) => time(a) - time(b));
    } else if (sort.value === 'Alphabetical A→Z') {
        return features.sort((a, b) => callsign(a).localeCompare(callsign(b)));
    } else if (sort.value === 'Alphabetical Z→A') {
        return features.sort((a, b) => callsign(b).localeCompare(callsign(a)));
    } else {
        return features.sort((a, b) => time(b) - time(a));
    }
}

const searchResults = computed<Feature[]>(() => {
    const term = featureSearch.value.trim().toLowerCase();
    if (!term) return [];

    return sortFeatures(Array.from(feats.value.values()).filter((feat) => {
        return (feat.properties.callsign || '').toLowerCase().includes(term);
    }));
});

const currentFolders = computed<PathNode<Feature>[]>(() => {
    if (!currentUid.value) return tree.value.nodes;
    const node = PathManager.findNodeById(tree.value.nodes, currentUid.value);
    return node ? node.children : tree.value.nodes;
});

const currentItems = computed<Feature[]>(() => {
    if (!currentUid.value) return sortFeatures([...orphanedFeats.value]);
    const node = PathManager.findNodeById(tree.value.nodes, currentUid.value);
    return sortFeatures(node ? Array.from(node.items) : [...orphanedFeats.value]);
});

/** Collect every feature id within a mission folder node (recursing into children). Mission folders are server-defined layer groups, so visibility is toggled by contained ids. */
function collectNodeIds(node: PathNode<Feature>): string[] {
    const ids: string[] = [];

    for (const feat of node.items) {
        ids.push(feat.id);
    }

    for (const child of node.children) {
        ids.push(...collectNodeIds(child));
    }

    return ids;
}

function isMissionFolderHidden(node: PathNode<Feature>): boolean {
    return FeatureVisibility.areFeaturesHidden(collectNodeIds(node));
}

function toggleMissionFolderVisibility(node: PathNode<Feature>): void {
    const ids = collectNodeIds(node);
    FeatureVisibility.setFeaturesHidden(ids, !FeatureVisibility.areFeaturesHidden(ids));
}

const crumbNames = computed<string[]>(() => {
    return pathStack.value.map((crumb) => {
        return tree.value.layerMap.get(crumb.uid)?.name ?? '(deleted)';
    });
});

function navigateToFolder(node: PathNode<Feature>): void {
    error.value = undefined;
    pathStack.value.push({ uid: node.id, name: node.name });
    currentUid.value = node.id;
}

/** Navigate to a breadcrumb depth - 0 is the mission root */
function navigateToDepth(depth: number): void {
    error.value = undefined;
    pathStack.value = pathStack.value.slice(0, depth);
    currentUid.value = depth === 0 ? null : pathStack.value[depth - 1].uid;
}

/**
 * Ensure the target layer can hold features - TAK Server only returns filed
 * UIDs for layers of type UID, so filing into other types would hide them
 */
function assertHoldsFeatures(layeruid: string): void {
    const layer = tree.value.layerMap.get(layeruid);

    if (!layer || layer.type !== 'UID') {
        throw new Error('This folder cannot contain features');
    }
}

async function onFolderDrop(node: PathNode<Feature>): Promise<void> {
    if (!draggedId.value || !writable.value) return;
    const id = draggedId.value;

    try {
        assertHoldsFeatures(node.id);

        await props.subscription.layer.attachFeatures(node.id, [id]);

        error.value = undefined;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }
}

async function onBreadcrumbDrop(depth: number): Promise<void> {
    if (!draggedId.value || !writable.value) return;
    const id = draggedId.value;

    try {
        if (depth === 0) {
            // Already at the mission root - nothing to move
            if (!currentUid.value) return;

            await props.subscription.layer.detachFeature(currentUid.value, id);
        } else {
            const crumb = pathStack.value[depth - 1];

            // Dropped on the folder currently being viewed - nothing to move
            if (crumb.uid === currentUid.value) return;

            assertHoldsFeatures(crumb.uid);

            await props.subscription.layer.attachFeatures(crumb.uid, [id]);
        }

        error.value = undefined;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }
}

function initSortable(element: HTMLElement): void {
    new Sortable(element, {
        sort: false,
        group: {
            name: 'mission-features',
            pull: false,
            put: false
        },
        handle: '.drag-handle',
        onStart: (evt) => {
            // FeatureRow renders the feature id on its .drag-handle element
            const handle = evt.item.querySelector<HTMLElement>('.drag-handle');
            draggedId.value = handle?.id || undefined;
        },
        onEnd: () => {
            draggedId.value = undefined;
        }
    });
}

// Sortable tracks the container's children dynamically, so it only needs to be
// created when the container element itself enters the DOM
watch(sortableItemsRef, (element, previous) => {
    if (previous) Sortable.get(previous)?.destroy();
    if (element) initSortable(element);
}, { flush: 'post' });

onBeforeUnmount(() => {
    if (sortableItemsRef.value) Sortable.get(sortableItemsRef.value)?.destroy();
});

function openEdit(node: PathNode<Feature>): void {
    editLayer.value = tree.value.layerMap.get(node.id);
}

async function deleteLayer(node: PathNode<Feature>): Promise<void> {
    await props.subscription.layer.delete(node.id);
}

async function push(): Promise<void> {
    pushing.value = true;
    try {
        // Failures are recorded on the rows, which the row error markers surface
        // Held in a local as vue/no-mutating-props mistakes push() for Array.push
        const { feature } = props.subscription;
        await feature.push();
    } finally {
        pushing.value = false;
    }
}

async function refresh() {
    createLayer.value = false;
    editLayer.value = undefined;
    error.value = undefined;
    refreshing.value = true;
    try {
        await Promise.all([
            props.subscription.feature.refresh(),
            props.subscription.layer.refresh(),
        ]);
    } finally {
        refreshing.value = false;
    }
}
</script>
