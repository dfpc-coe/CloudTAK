import { ref, computed, watch, onUnmounted, type Ref, type ComputedRef } from 'vue';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { footprint, type Telemetry, type Footprint } from '../components/util/video/klv.ts';
import type { PlaybackProtocol } from '../components/util/video/protocol.ts';
import VideoMapOverlay from '../lib/video-map.ts';
import OverlayManager from '../base/overlay.ts';
import { useMapStore } from '../stores/map.ts';
import { useFloatStore } from '../stores/float.ts';

/** A feed quiet for this long no longer says where its picture belongs */
const TELEMETRY_STALE_MS = 10000;
/** Feeds send telemetry up to once a frame, far more often than the map needs to move */
const TELEMETRY_INTERVAL_MS = 200;

/**
 * Video on the map, for streams whose KLV says what ground they show
 */
export function useVideoOnMap(options: {
    uid: string,
    element: () => HTMLVideoElement | undefined,
    sourceType: () => string | undefined,
    /** Applied to each footprint before it is drawn */
    correct?: (found: Footprint, telemetry: Telemetry) => Footprint
}): {
    onMap: ComputedRef<boolean>,
    canShowOnMap: Ref<boolean>,
    opacity: Ref<number>,
    follow: Ref<boolean>,
    liveMap: () => MapLibreMap | undefined,
    onTelemetry: (telemetry: Telemetry) => void,
    onProtocol: (protocol: PlaybackProtocol) => void
} {
    const floatStore = useFloatStore();
    const mapStore = useMapStore();

    const canShowOnMap = ref(false);
    const opacity = ref(85);
    const follow = ref(true);
    const onMap = computed(() => floatStore.videoOnMap === options.uid);

    let overlay: VideoMapOverlay | undefined;
    /** The map `overlay` is drawn on, CloudTAK can rebuild it while the pane stays open */
    let map: MapLibreMap | undefined;
    let stale: ReturnType<typeof setTimeout> | undefined;
    let throttle: ReturnType<typeof setTimeout> | undefined;
    let pending: Telemetry | undefined;

    function liveMap(): MapLibreMap | undefined {
        try {
            return mapStore.map;
        } catch {
            // Between a map being torn down and the next one starting
            return undefined;
        }
    }

    function onTelemetry(telemetry: Telemetry): void {
        if (throttle !== undefined) {
            pending = telemetry;
            return;
        }

        apply(telemetry);
        throttle = setTimeout(() => {
            throttle = undefined;
            const next = pending;
            pending = undefined;
            if (next) onTelemetry(next);
        }, TELEMETRY_INTERVAL_MS);
    }

    function apply(telemetry: Telemetry): void {
        const current = liveMap();
        if (!current) return;
        if (overlay && map !== current) dropOverlay();

        const element = options.element();
        const aspect = element?.videoWidth ? element.videoWidth / element.videoHeight : undefined;
        const found = footprint(telemetry, aspect);
        if (!found) return;
        const next = options.correct?.(found, telemetry) ?? found;

        // Stay under the markers
        map = current;
        overlay ??= new VideoMapOverlay(map, options.uid, () => {
            return OverlayManager.loaded.find((o) => o.id === -1)?.anchorLayerId();
        }, options.sourceType);
        overlay.update(next);
        canShowOnMap.value = !onMap.value;

        clearTimeout(stale);
        stale = setTimeout(dropOverlay, TELEMETRY_STALE_MS);

        if (!onMap.value) return;
        // The player replaces its video element when it recovers from an error
        if (element && overlay.projecting !== element) overlay.project(element);
        // Moving the map now would cut short a zoom, such as the one which frames the video
        if (follow.value && !map.isZooming()) map.easeTo({ center: next.centre, duration: 500 });
    }

    function onProtocol(protocol: PlaybackProtocol): void {
        // HLS carries no KLV
        if (protocol !== 'webrtc') dropOverlay();
    }

    function dropOverlay(): void {
        clearTimeout(stale);
        clearTimeout(throttle);
        throttle = pending = undefined;
        map?.off('dragstart', stopFollowing);
        overlay?.remove();
        overlay = undefined;
        canShowOnMap.value = false;
        if (onMap.value) floatStore.videoOnMap = undefined;
    }

    function frameFootprint({ corners }: Footprint): void {
        const lons = corners.map((c) => c[0]);
        const lats = corners.map((c) => c[1]);
        map?.fitBounds(
            [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
            { padding: 80, maxZoom: 18, duration: 800 }
        );
    }

    /** Someone looking elsewhere does not want to be pulled back */
    function stopFollowing(): void {
        follow.value = false;
    }

    watch(onMap, (shown) => {
        canShowOnMap.value = !shown && !!overlay;
        if (!overlay) return;

        map?.off('dragstart', stopFollowing);
        if (!shown) {
            overlay.unproject();
            return;
        }

        follow.value = true;
        overlay.setOpacity(opacity.value / 100);
        // Without a video yet, the next telemetry draws the picture
        const element = options.element();
        if (element) overlay.project(element);
        if (overlay.footprint) frameFootprint(overlay.footprint);
        map?.on('dragstart', stopFollowing);
    });

    watch(opacity, (value) => overlay?.setOpacity(value / 100));

    onUnmounted(dropOverlay);

    return { onMap, canShowOnMap, opacity, follow, liveMap, onTelemetry, onProtocol };
}
