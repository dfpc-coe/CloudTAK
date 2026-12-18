<template>
    <div
        class='d-flex position-relative map-shell'
        :class='{ "map-shell--broadcast-chip": mapStore.standbyFor }'
        style='height: calc(100vh) !important;'
        :style='{
            "--map-side-offset": `${mapSideOffset}px`,
            "--map-compact-menu-size": "60px"
        }'
        data-bs-theme-base='neutral'
        data-bs-theme-primary='blue'
    >
        <div
            ref='map'
            style='width: 100%;'
        />

        <MapLoading
            v-if='loading || !mapStore.isMapLoaded'
            :stage='mapStore.loadingStage'
        />

        <template v-if='mapStore.isMapLoaded && !loading'>
            <!-- Scrim tinting the transparent native status bar inset to match
                 the top map controls - collapses to 0 height on web and is
                 omitted on iOS, where the status bar sits fully transparent
                 over the map -->
            <div
                v-if='!isIOSPlatform()'
                class='position-absolute top-0 start-0 end-0'
                style='
                    z-index: 5;
                    height: var(--status-bar-height, 0px);
                    background-color: rgba(0, 0, 0, 0.5);
                    pointer-events: none;
                '
            />

            <WarnConfiguration
                v-if='warnConfiguration'
                :page='warnConfiguration'
                @close='warnConfiguration = undefined'
            />
            <WarnChannels
                v-else-if='warnChannels'
                @close='warnChannels = false'
            />

            <DrawOverlay
                v-if='isDrawing'
            />

            <GenericBottomPane v-if='mode === "SetLocation"'>
                <div
                    class='card cloudtak-panel user-select-none'
                >
                    <div class='card-header'>
                        <div class='col-8'>
                            <IconLocationPin
                                class='me-2'
                                :size='20'
                            />
                            <span>Click on the map to {{ mapStore.location === LocationState.Preset ? 'update' : 'set' }} your location</span>
                        </div>
                        <div class='col-4 d-flex align-items-center'>
                            <div class='ms-auto btn-list'>
                                <button
                                    class='btn btn-sm use-gps-btn'
                                    @click='exitManualMode'
                                >
                                    <IconLocation
                                        :size='16'
                                        class='me-1'
                                    />
                                    Use GPS
                                </button>
                                <TablerIconButton
                                    title='Cancel Manual Location'
                                    @click='cancelLocationSetting'
                                >
                                    <IconX
                                        :size='24'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                            </div>
                        </div>
                    </div>
                </div>
            </GenericBottomPane>
            <GPSPanel
                :mode='mode'
                @set-location='setLocation'
                @to-location='toLocation'
            />
            <PluginPane v-if='mode === "Default" && !isDrawing' />
            <div
                v-if='mapStore.selected.size'
                class='position-absolute'
                style='
                    bottom: calc(var(--map-gps-panel-size, 84px) + var(--map-gps-chip-size, 0px) + 16px + var(--map-bottom-inset, 0px));
                    left: calc(8px + env(safe-area-inset-left, 0px));
                '
            >
                <SelectFeats :selected='mapStore.selected' />
            </div>

            <TopBar
                v-if='mode === "Default"'
                :menu-shown='!noMenuShown'
            />
            <div
                v-if='navigation.active'
                class='position-absolute start-50 translate-middle-x'
                style='z-index: 2; top: var(--status-bar-height, 0px);'
            >
                <Navigating />
            </div>
            <MapControls
                v-if='mode === "Default"'
                :class='{ "cloudtak-left-controls--nav": navigation.active }'
            />

            <TablerModal
                v-if='mapStore.searchShown'
                :dismissable='true'
                size='lg'
                @close='mapStore.searchShown = false'
            >
                <SearchBox
                    variant='panel'
                    placeholder='Search places, overlays, coordinates, or callsigns'
                    :autofocus='true'
                    :overlays='true'
                    @select='mapStore.searchShown = false'
                    @close='mapStore.searchShown = false'
                />
            </TablerModal>

            <MainMenu
                v-if='
                    mapStore.isMapLoaded
                        && (
                            (noMenuShown && !isMobileDetected)
                            || (!noMenuShown)
                        )
                '
                :compact='noMenuShown'
            />

            <div
                v-if='mapStore.isMapLoaded && isMobileDetected && mode === "Default"'
                class='position-absolute'
                style='
                    z-index: 4;
                    bottom: var(--map-bottom-inset, 0px);
                    right: env(safe-area-inset-right, 0px);
                    padding: 8px;
                '
            >
                <ServerStatus :size='38' />
            </div>

            <MultipleSelect
                v-if='mapStore.select.feats.length'
                @selected='selectFeat($event)'
            />

            <!-- Keyed on the radial target so repointing at a new feature remounts the component and regenerates its menu items -->
            <RadialMenu
                v-else-if='mapStore.radial.mode'
                :key='`${mapStore.radial.mode}:${mapStore.radial.cot?.properties?.id ?? ""}`'
                @close='closeRadial'
                @click='handleRadial($event)'
            />

            <template
                v-for='float in floatStore.panes.values()'
                :key='float.uid'
            >
                <component
                    :is='float.component'
                    :uid='float.uid'
                    @close='floatStore.panes.delete(float.uid)'
                />
            </template>

            <BufferInput
                v-if='bufferCotId'
                :cot-id='bufferCotId'
                @close='bufferCotId = null'
            />

            <template v-if='upload.shown'>
                <TablerModal>
                    <div class='modal-status bg-red' />
                    <button
                        type='button'
                        class='btn-close'
                        aria-label='Close'
                        @click='closeUpload'
                    />
                    <div class='modal-body text-body'>
                        <Upload
                            :key='upload.count - upload.files.length'
                            :url='stdurl("/api/import")'
                            method='PUT'
                            :cancel='false'
                            :initial='upload.files[0]'
                            @cancel='closeUpload'
                            @error='uploadError($event)'
                            @done='fileUpload($event)'
                        />
                    </div>
                </TablerModal>
            </template>

            <MissionInviteModal
                v-if='inviteMission'
                :mission='inviteMission'
                @close='inviteMission = undefined'
            />
        </template>
    </div>
</template>

<script setup lang='ts'>
import GeoJSONInput from './Inputs/GeoJSONInput.vue';
import BufferInput from './Inputs/BufferInput.vue';
import { ref, shallowRef, watch, computed, toRaw, markRaw, nextTick, onMounted, onBeforeUnmount, useTemplateRef } from 'vue';
import GPSPanel from './GPSPanel/GPSPanel.vue';
import PluginPane from './PluginPane.vue';
import MapControls from './MapControls.vue';
import {useRoute, useRouter } from 'vue-router';
import Navigating from '../../plugins/routes/Navigating.vue';
import TopBar from './TopBar.vue';
import DrawOverlay from './util/DrawOverlay.vue';
import WarnChannels from './util/WarnChannels.vue';
import SearchBox from './util/SearchBox.vue';
import WarnConfiguration, { isPermissionsWarningDismissed } from './util/WarnConfiguration.vue';
import type { WarnConfigurationPage } from './util/WarnConfiguration.vue';
import GenericBottomPane from './GenericBottomPane.vue';
import type { MapGeoJSONFeature, LngLatLike, MapMouseEvent } from 'maplibre-gl';
import type { Feature } from '../../types.ts';
import {
    IconLocationPin,
    IconLocation,
    IconX,
} from '@tabler/icons-vue';
import SelectFeats from './util/SelectFeats.vue';
import MultipleSelect from './util/MultipleSelect.vue';
import MainMenu from './MainMenu.vue';
import ServerStatus from './ServerStatus.vue';
import {
    TablerIconButton,
    TablerModal,
} from '@tak-ps/vue-tabler';
import { LocationState, WorkerMessageType } from '../../utils/events.ts';
import type { WorkerMessage } from '../../utils/events.ts';
import { v4 as randomUUID } from 'uuid';
import { lineString as turfLineString, point as turfPoint } from '@turf/helpers';
import nearestPointOnLine from '@turf/nearest-point-on-line';
import lineSplit from '@turf/line-split';
import COT from '../../base/cot.ts';
import MapLoading from './MapLoading.vue';
import 'maplibre-gl/dist/maplibre-gl.css';
import RadialMenu from './RadialMenu/RadialMenu.vue';
import { useMapStore } from '../../stores/map.ts';
import { useNavigationStore } from '../../plugins/routes/navigation.ts';
import { useDeviceStore } from '../../stores/device.ts';
import { useAppStore } from '../../stores/app.ts';
import { DrawToolMode } from '../../stores/modules/draw.ts';
import { useFloatStore } from '../../stores/float.ts';
import Upload from '../util/Upload.vue';
import { stdurl } from '../../std.ts';
import ProfileConfig from '../../base/profile.ts';
import { cutOverlayFeature } from './util/featureCut.ts';
import { isIOSPlatform, isNativePlatform, addAppLifecycleListeners } from '../../utils/capacitor.ts';
import { addSharedFilesListener, type SharedFile } from '@cloudtak/share-intake';
import { TimeoutError } from '../../utils/async.ts';
import { copyFeatureToClipboard, readFeatureFromClipboard } from '../../stores/device/clipboard.ts';
import MissionInviteModal from '../../plugins/missions/MissionInviteModal.vue';

const mapStore = useMapStore();
const navigation = useNavigationStore();
const deviceStore = useDeviceStore();
const appStore = useAppStore();
const floatStore = useFloatStore();

const router = useRouter();
const route = useRoute();

const emit = defineEmits(['err']);

const mode = ref<string>('Default');
const locationClickHandler = ref<((e: MapMouseEvent) => void) | null>(null);
const height = ref<number>(window.innerHeight);
const width = ref<number>(window.innerWidth);

appStore.isMobileDetected = detectMobile();

const warnChannels = ref<boolean>(false)

const warnConfiguration = ref<WarnConfigurationPage | undefined>();

const upload = shallowRef<{
    shown: boolean;
    dragging: boolean;
    files: SharedFile[];
    count: number;
}>({
    shown: false,
    dragging: false,
    files: [],
    count: 0
})

const bufferCotId = ref<string | null>(null)

const inviteMission = ref<{
    name: string;
    guid: string;
    token: string;
    authorUid: string;
    tool: string;
    type: string;
} | undefined>();

let inviteChannel: BroadcastChannel | undefined;

const loading = ref(true)

// A boot suspended by a background transition can wedge - reload on resume
let bootComplete = false;
let bootInterrupted = false;
let unmounted = false;
let removeAppLifecycleListeners: (() => void) | undefined;
let removeSharedFilesListener: (() => void) | undefined;

// A boot stage that times out on native is reloaded rather than retried in
// place - terminating a worker mid-open can wedge the next attempt. Once per
// page session, so a second timeout falls through to the error and Hard Reset.
const BOOT_TIMEOUT_RELOAD_KEY = 'cloudtak::boot-timeout-reloaded';

function reloadOnceForBootTimeout(): boolean {
    try {
        if (sessionStorage.getItem(BOOT_TIMEOUT_RELOAD_KEY)) return false;
        sessionStorage.setItem(BOOT_TIMEOUT_RELOAD_KEY, '1');
    } catch {
        return false;
    }

    location.reload();
    return true;
}

// A stage that hung, or the worker's storage probe giving up, both mean
// IndexedDB is not answering. The probe's error arrives through Comlink,
// which keeps the name but not the class.
function isStorageStall(err: Error): boolean {
    return err instanceof TimeoutError || err.name === 'DatabaseUnavailableError';
}

function clearBootTimeoutReloadGuard(): void {
    try {
        sessionStorage.removeItem(BOOT_TIMEOUT_RELOAD_KEY);
    } catch {
        // storage unavailable - the guard was never set either
    }
}

function detectMobile() {
  //TODO: This needs to follow something like:
  // https://stackoverflow.com/questions/47219272/how-can-i-monitor-changing-window-sizes-in-vue
    return (
        ( width.value <= 576 )
        || ( height.value <= 576 )
    );
}

const isMobileDetected = computed(() => {
    return detectMobile();
});

const isDrawing = computed(() => {
    return mapStore.draw.mode !== DrawToolMode.STATIC;
});

watch(isMobileDetected, () => {
    appStore.isMobileDetected = isMobileDetected.value;
});

watch(() => mapStore.toImport.length, async (length) => {
    if (!length) return;

    const features = toRaw(mapStore.toImport).slice();
    mapStore.toImport = [];

    // Delete first so a pane already open from the Draw Tools remounts with the dropped features
    const uid = 'geojson-import';
    floatStore.delete(uid);
    await nextTick();

    floatStore.add({
        uid,
        name: 'GeoJSON Import',
        component: GeoJSONInput,
        config: { features },
        height: 500,
        width: 500,
        corner: 'top-right',
    });
});

watch(() => appStore.resolvedTheme, (theme) => {
    if (!mapStore._map || !mapStore.isMapLoaded) return;
    mapStore.map.setGlobalStateProperty('theme', theme);
});

const mapRef = useTemplateRef<HTMLElement>('map');

const noMenuShown = computed<boolean>(() => {
    return (!route.name || !String(route.name).startsWith('home-menu'))
});

const mapSideOffset = computed(() => {
    if (isMobileDetected.value) return 0;

    // `toastOffset.x` includes a 10px buffer for notification toasts.
    // Remove that padding so right-side map controls align flush with the visible menu edge.
    return Math.max(mapStore.toastOffset.x - 10, 0);
});

onMounted(async () => {
    // ensure uncaught errors in the stack are captured into vue context
    window.addEventListener('error', (evt) => {
        console.error(evt);
        evt.preventDefault();
        emit('err', new Error(evt.message));
    });

    window.addEventListener('resize', () => {
        height.value = window.innerHeight;
        width.value = window.innerWidth;
    });

    if (!mapRef.value) throw new Error('Map Element could not be found - Please refresh the page and try again');

    if (isNativePlatform()) {
        removeAppLifecycleListeners = await addAppLifecycleListeners({
            pause: () => {
                // A new background gets its own reload attempt
                clearBootTimeoutReloadGuard();

                if (!bootComplete) {
                    bootInterrupted = true;
                    return;
                }

                // Storage must be idle while backgrounded - see mapStore.suspend()
                void mapStore.suspend();
            },
            resume: () => {
                if (bootInterrupted) {
                    location.reload();
                    return;
                }

                if (bootComplete) void mapStore.resume();
            }
        });
    }

    let bootError: Error | undefined;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            await mapStore.init(mapRef.value);
            bootError = undefined;
            break;
        } catch (err) {
            bootError = err instanceof Error ? err : new Error(String(err));
            console.error(`Map boot attempt ${attempt} failed:`, err);

            if (attempt === 3) break;
            if (unmounted) return;

            // Native never retries a stalled stage in place: destroy would
            // terminate a worker mid-open, and its teardown is unbounded.
            // Reload once per background, otherwise surface the error.
            if (isNativePlatform() && isStorageStall(bootError)) {
                if (reloadOnceForBootTimeout()) return;
                break;
            }

            try {
                await mapStore.destroy();
            } catch (err) {
                console.error('Map teardown failed:', err);
            }
            mapStore.loadingStage = 'Load failed - retrying…';
            await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
        }
    }

    bootComplete = true;

    if (bootError) {
        emit('err', bootError);
        return;
    }

    clearBootTimeoutReloadGuard();

    // TODO these are no longer reactive, does it matter?
    warnChannels.value = await mapStore.worker.profile.hasNoChannels();
    if (await mapStore.worker.profile.hasNoConfiguration()) {
        warnConfiguration.value = 'details';
    } else if (!deviceStore.hasRequiredPermissions() && !isPermissionsWarningDismissed()) {
        warnConfiguration.value = 'permissions';
    }

    loading.value = false;

    window.addEventListener('dragover', (e) => {
        e.preventDefault();

        const dt = e.dataTransfer;
        if (dt && dt.types && (dt.types.indexOf ? dt.types.indexOf('Files') != -1 : dt.types.includes('Files'))) {
            upload.value = { ...upload.value, shown: true, dragging: true };
        }
    });

    const removeShared = await addSharedFilesListener((files) => {
        const queued = upload.value.files.concat(files);
        upload.value = {
            ...upload.value,
            shown: true,
            files: queued,
            count: upload.value.files.length ? upload.value.count + files.length : files.length
        };
    });

    if (unmounted) {
        removeShared();
    } else {
        removeSharedFilesListener = removeShared;
    }

    window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
            e.preventDefault();
            mapStore.searchShown = true;
        }
    });

    window.addEventListener('keyup', (e) => {
        if (e.key == 'Escape') {
            if (mapStore.searchShown) {
                mapStore.searchShown = false;
            } else if (mapStore.radial.mode) {
                closeRadial()
            } else if (mapStore.select.feats) {
                mapStore.select.feats = [];
            } else if (route.path.startsWith("/")) {
                router.push("/");
            }
        }
    });

    inviteChannel = new BroadcastChannel('cloudtak');
    inviteChannel.onmessage = (event: MessageEvent<WorkerMessage>) => {
        const msg = event.data;
        if (msg && msg.type === WorkerMessageType.Mission_Invite) {
            inviteMission.value = msg.body;
        }
    };
});

onBeforeUnmount(() => {
    unmounted = true;
    bootComplete = true;
    removeAppLifecycleListeners?.();
    removeSharedFilesListener?.();
    inviteChannel?.close();
    mapStore.destroy().catch((err: unknown) => {
        console.error('Map teardown failed:', err);
    });
});

function selectFeat(selectedFeat: MapGeoJSONFeature | COT) {
    if (selectedFeat instanceof COT) {
        // Mirror a direct marker click - open the radial menu for the CoT rather than the CoTView sidebar
        const lngLat = mapStore.map.unproject([mapStore.select.x, mapStore.select.y]);

        mapStore.select.feats = [];

        void mapStore.radialClick(selectedFeat.as_feature(), {
            lngLat,
            point: mapStore.map.project(lngLat),
            mode: 'cot'
        }).catch((err) => {
            console.error('Failed to open radial menu for selected CoT', err);
        });
    } else {
        mapStore.select.feats = [];
        mapStore.viewedFeature = markRaw(selectedFeat);
        router.push(`/menu/feature`);
    }
}

function closeRadial() {
    mapStore.radial.mode = undefined;
    mapStore.radial.cot = undefined;
}

async function toLocation() {
    const location = await mapStore.worker.profile.location;

    mapStore.armSelfFollow();

    if ([LocationState.Preset, LocationState.Live].includes(location.source)) {
        mapStore.map.jumpTo({
            center: location.coordinates as LngLatLike,
            zoom: 14
        });
    } else {
        throw new Error('No Location Set or Location could not be retrieved');
    }
}

function setLocation() {
    mapStore.manualLocationMode = true;
    mode.value = 'SetLocation';
    mapStore.map.getCanvas().style.cursor = 'crosshair';

    locationClickHandler.value = async (e: MapMouseEvent) => {
        mapStore.map.getCanvas().style.cursor = '';
        mode.value = 'Default';
        locationClickHandler.value = null;

        await mapStore.worker.profile.update({
            tak_loc: {
                type: 'Point',
                coordinates: [e.lngLat.lng, e.lngLat.lat]
            }
        });

        await mapStore.refresh();
    };

    mapStore.map.once('click', locationClickHandler.value);
}

function cancelLocationSetting() {
    mapStore.manualLocationMode = false;
    mode.value = 'Default';
    mapStore.map.getCanvas().style.cursor = '';

    if (locationClickHandler.value) {
        mapStore.map.off('click', locationClickHandler.value);
        locationClickHandler.value = null;
    }
}

async function exitManualMode() {
    mapStore.manualLocationMode = false;
    mode.value = 'Default';
    mapStore.map.getCanvas().style.cursor = '';

    if (locationClickHandler.value) {
        mapStore.map.off('click', locationClickHandler.value);
        locationClickHandler.value = null;
    }

    mapStore.location = LocationState.Loading;

    // Remove current location dot from map by removing user's CoT
    const username = await ProfileConfig.get('username');
    const userUid = `ANDROID-CloudTAK-${username ? username.value : 'unknown'}`;
    await mapStore.worker.db.remove(userUid);

    await mapStore.worker.profile.update({ tak_loc: null });

    void mapStore.startLocationWatch();

    await mapStore.refresh();
}

function closeUpload() {
    for (const file of upload.value.files) void file.discard();
    upload.value = { shown: false, dragging: false, files: [], count: 0 };
}

function uploadError(err: Error) {
    if (!upload.value.files.length) return;

    closeUpload();
    throw err;
}

function fileUpload(event: unknown) {
    const { files, count } = upload.value;

    if (files.length > 1) {
        upload.value = { ...upload.value, files: files.slice(1) };
        return;
    }

    closeUpload();

    if (count > 1) {
        router.push('/menu/imports');
    } else {
        const imp = event as { imports: Array<{ uid: string }> };
        router.push(`/menu/imports/${imp.imports[0].uid}`)
    }
}

async function handleRadial(event: string): Promise<void> {
    if (!mapStore.radial.cot) return;
    if (!mapStore.radial.cot.properties) mapStore.radial.cot.properties = {};

    if (event === 'cot:view') {
        router.push(`/cot/${mapStore.radial.cot.properties.id}`);
        closeRadial()
    } else if (event === 'cot:play') {
        await floatStore.addCOT(mapStore.radial.cot.properties.id);
        closeRadial()
    } else if (event === 'cot:delete') {
        const cot = mapStore.radial.cot;
        closeRadial()

        if (route.name === 'home-menu-cot' && route.params.uid === (cot.properties.id || cot.id)) {
            router.push('/');
        }

        await mapStore.worker.db.remove(String(cot.properties.id || cot.id), {
            mission: true
        })

        await mapStore.refresh();
    } else if (event === 'cot:lock') {
        mapStore.locked.push(mapStore.radial.cot.properties ? mapStore.radial.cot.properties.id : mapStore.radial.cot.id);
        closeRadial()
    } else if (event === 'cot:edit') {
        const cot = await mapStore.worker.db.get(mapStore.radial.cot.properties.id || mapStore.radial.cot.id, {
            mission: true
        })

        if (!cot) throw new Error('Cannot Find COT Marker');
        await mapStore.draw.edit(cot);

        closeRadial()
    } else if (event === 'feat:view') {
        selectFeat(mapStore.radial.cot as MapGeoJSONFeature);
        closeRadial()
    } else if (event === 'feat:cut') {
        await cutOverlayFeature(mapStore, mapStore.radial.cot as MapGeoJSONFeature);
        closeRadial()
    } else if (event === 'context:new') {
        const feat = toRaw(mapStore.radial.cot as Feature) as Feature;

        await mapStore.worker.db.add(feat, {
            authored: true,
            // Fresh id from the contextmenu - it cannot already be in a Mission
            skipMissionLookup: true
        });

        await mapStore.refresh();
        closeRadial()
    } else if (event === 'cot:copy') {
        const cotFeat = await mapStore.worker.db.get(
            mapStore.radial.cot.properties.id || String(mapStore.radial.cot.id),
            { mission: true }
        );

        closeRadial();
        if (!cotFeat) throw new Error('Cannot find COT to copy');

        await copyFeatureToClipboard({
            id: cotFeat.id,
            type: 'Feature',
            path: cotFeat.path || '/',
            properties: cotFeat.properties,
            geometry: cotFeat.geometry
        } as Feature);
    } else if (event === 'context:paste') {
        const lngLat = mapStore.radial.lngLat;
        closeRadial();

        if (!lngLat) throw new Error('Cannot determine paste location');

        const feat = await readFeatureFromClipboard();
        if (!feat) throw new Error('Clipboard does not contain a GeoJSON Point Feature');

        const id = randomUUID();
        feat.id = id;
        feat.properties.id = id;

        feat.geometry = {
            type: 'Point',
            coordinates: [lngLat.lng, lngLat.lat]
        };
        feat.properties.center = [lngLat.lng, lngLat.lat];

        // Pasted features are authored copies - archive so they survive going stale
        feat.properties.archived = true;

        await mapStore.worker.db.add(feat, {
            authored: true,
            // Fresh id - it cannot already be in a Mission
            skipMissionLookup: true
        });

        await mapStore.refresh();
    } else if (event === 'context:info') {
        // @ts-expect-error Figure out geometry.coordinates type
        router.push(`/query/${encodeURIComponent(mapStore.radial.cot.geometry.coordinates.join(','))}`);
        closeRadial()
    } else if (event === 'cot:geometry-buffer') {
        bufferCotId.value = mapStore.radial.cot.properties.id || String(mapStore.radial.cot.id);
        closeRadial();
    } else if (event === 'cot:geometry-split') {
        const cotFeat = await mapStore.worker.db.get(
            mapStore.radial.cot.properties.id || String(mapStore.radial.cot.id),
            { mission: true }
        );

        if (!cotFeat) throw new Error('Cannot find COT to split');
        if (cotFeat.geometry.type !== 'LineString') throw new Error('Can only split LineString geometries');

        const line = turfLineString(cotFeat.geometry.coordinates as [number, number][]);
        const click = turfPoint([mapStore.radial.lngLat!.lng, mapStore.radial.lngLat!.lat]);

        const snapped = nearestPointOnLine(line, click);
        const split = lineSplit(line, snapped);

        if (split.features.length < 2) {
            closeRadial();
            throw new Error('Cannot split: click point is too close to a line endpoint');
        }

        const coordsA = split.features[0].geometry.coordinates as [number, number][];
        const coordsB = split.features[1].geometry.coordinates as [number, number][];

        const now = new Date();
        const idA = randomUUID();
        const idB = randomUUID();

        const baseProps = { ...cotFeat.properties };

        const featA: Feature = {
            id: idA,
            type: 'Feature',
            path: cotFeat.path || '/',
            properties: {
                ...baseProps,
                id: idA,
                callsign: `${cotFeat.properties.callsign} (1)`,
                time: now.toISOString(),
                start: now.toISOString(),
            },
            geometry: { type: 'LineString', coordinates: coordsA }
        };

        const featB: Feature = {
            id: idB,
            type: 'Feature',
            path: cotFeat.path || '/',
            properties: {
                ...baseProps,
                id: idB,
                callsign: `${cotFeat.properties.callsign} (2)`,
                time: now.toISOString(),
                start: now.toISOString(),
            },
            geometry: { type: 'LineString', coordinates: coordsB }
        };

        closeRadial();
        await mapStore.worker.db.remove(String(cotFeat.id), { mission: true });
        await mapStore.worker.db.add(featA, { authored: true });
        await mapStore.worker.db.add(featB, { authored: true });
        await mapStore.refresh();
    } else {
        closeRadial()
        throw new Error(`Unimplemented Radial Action: ${event}`);
    }
}

</script>

<style>
.maplibregl-ctrl-scale {
    background-color: transparent !important;
    color: #ffffff;
    text-align: center;
    text-shadow: 1px 0 0 black, -1px 0 0 black, 0 1px 0 black, 0 -1px 0 black;
    border-bottom: 1px solid #fff;
    border-left: 1px solid #fff;
    border-right: 1px solid #fff;
    margin: 0;
}

.maplibregl-ctrl-scale::before {
    background-color: transparent !important;
    border-bottom: 1px solid #000;
    border-left: 1px solid #000;
    border-right: 1px solid #000;
    content: "";
    display: block;
    position: absolute;
    top: 0px;
    left: 1px;
    right: 1px;
    bottom: 1px;
}

.map-shell {
    --map-gps-panel-size: 84px;
    --map-bottom-inset: env(safe-area-inset-bottom, 0px);
}

.map-shell--broadcast-chip {
    --map-gps-chip-size: 42px;
}

.maplibregl-ctrl-bottom-left {
    bottom: calc(var(--map-gps-panel-size, 84px) + var(--map-gps-chip-size, 0px) + 12px + var(--map-bottom-inset, 0px));
    left: calc(8px + env(safe-area-inset-left, 0px));
    right: auto;
    margin: 0;
    z-index: 3 !important;
    pointer-events: none;
}

.maplibregl-ctrl-bottom-right {
    bottom: calc(4px + var(--map-bottom-inset, 0px));
    right: calc(var(--map-side-offset, 0px) + 8px + env(safe-area-inset-right, 0px));
    left: auto;
    z-index: 3 !important;
    color: black !important;
}

.maplibregl-ctrl-attrib a {
    color: black !important;
}

html[data-bs-theme='dark'] .use-gps-btn {
    --bs-btn-color: rgba(255, 255, 255, 0.92);
    --bs-btn-border-color: rgba(255, 255, 255, 0.35);
    --bs-btn-hover-color: #182433;
    --bs-btn-hover-bg: rgba(255, 255, 255, 0.92);
    --bs-btn-hover-border-color: rgba(255, 255, 255, 0.92);
}

html[data-bs-theme='light'] .use-gps-btn {
    --bs-btn-color: var(--tblr-body-color);
    --bs-btn-border-color: var(--tblr-border-color);
    --bs-btn-hover-color: var(--tblr-bg-surface);
    --bs-btn-hover-bg: var(--tblr-primary);
    --bs-btn-hover-border-color: var(--tblr-primary);
}

@media (max-width: 600px) {
    .maplibregl-ctrl-bottom-left {
        left: calc(4px + env(safe-area-inset-left, 0px));
    }

    .maplibregl-ctrl-bottom-right {
        right: calc(58px + env(safe-area-inset-right, 0px));
    }
}
</style>
