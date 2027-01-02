/*
* FloatStore - Maintain Floating Panes ontop of the Map View
*/

import { defineStore } from 'pinia'
import { markRaw, defineAsyncComponent } from 'vue';
import type { Component } from 'vue';
import { useMapStore } from './map.ts';
import type { VideoConnection, VideoLease, Attachment, InputFeature } from '../types.ts';

const FloatingVideo = defineAsyncComponent(() => import('../components/CloudTAK/util/FloatingVideo.vue'));
const FloatingAttachment = defineAsyncComponent(() => import('../components/CloudTAK/util/FloatingAttachment.vue'));

export enum VideoStoreType {
    COT = 'cot',
    CONNECTION = 'connection',
    LEASE = 'lease'
}

export type PaneVideoConfig = {
    type: VideoStoreType,
    url?: string,
    lease?: number,
}

export type PaneAttachmentConfig = {
    attachment: Attachment,
}

export type PaneGeoJSONConfig = {
    features: InputFeature[],
}

export type PaneCreateEventConfig = {
    coordinates?: number[],
    location?: string,
    channel?: number,
    navigate?: boolean,
}

export type PaneConfig = Record<string, unknown>;

export type PaneCorner = 'top-left' | 'top-right';

export type Pane<C extends PaneConfig = PaneConfig> = {
    uid: string,
    name?: string,
    component: Component,
    config: C,
    height: number,
    width: number,
    x: number,
    y: number,
}

// Panes open one 8px gutter clear of the 40px-wide left control column (which
// ends at 48px, plus any left safe-area inset) and of the top bar (60px, which ends at
// 68px; shorter on a landscape phone), matching the
// gutters the map chrome uses between itself and the viewport edge.
const PANE_GUTTER = 8;
const PANE_DEFAULT_X = 56;
const PANE_DEFAULT_Y = 76;
const PANE_TOP_BAR_HEIGHT = 60;
const PANE_DEFAULT_WIDTH = 400;
const PANE_DEFAULT_HEIGHT = 300;


// --status-bar-height is a CSS expression over env(), so the native inset
// has to be measured rather than parsed.
function statusBarInset(): number {
    return measure('height', 'var(--status-bar-height, 0px)');
}

// A notch or rounded corner on the left of a landscape phone
function leftInset(): number {
    return measure('width', 'env(safe-area-inset-left, 0px)');
}

function measure(dimension: 'width' | 'height', value: string): number {
    if (typeof document === 'undefined') return 0;

    const probe = document.createElement('div');
    probe.style.cssText = `position: absolute; visibility: hidden; ${dimension}: ${value};`;
    document.body.appendChild(probe);
    const size = dimension === 'width' ? probe.offsetWidth : probe.offsetHeight;
    probe.remove();
    return size;
}

// How much shorter the top bar is than its default (it is compacted on a landscape phone)
function topBarSaving(): number {
    if (typeof document === 'undefined') return 0;
    const declared = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cloudtak-top-bar-height'));
    return Number.isFinite(declared) ? Math.max(PANE_TOP_BAR_HEIGHT - declared, 0) : 0;
}

// Left edge of the right-hand menu panel (its resize handle hangs outside it),
// or the viewport gutter when no menu is rendered.
function menuEdge(): number {
    if (typeof window === 'undefined') return 0;

    const menu = document.querySelector('.cloudtak-main-menu');
    return menu ? menu.getBoundingClientRect().left : window.innerWidth - PANE_GUTTER;
}

function defaultPosition(corner: PaneCorner = 'top-left', width = PANE_DEFAULT_WIDTH): { x: number, y: number } {
    const y = PANE_DEFAULT_Y + statusBarInset() - topBarSaving();

    if (corner === 'top-right') {
        return {
            x: Math.max(menuEdge() - PANE_GUTTER - width, PANE_DEFAULT_X),
            y,
        };
    }

    return { x: PANE_DEFAULT_X + leftInset(), y };
}

export const useFloatStore = defineStore('float', {
    state: (): {
        panes: Map<string, Pane>
        /** The one video pane whose picture is drawn on the map */
        videoOnMap?: string
    } => {
        return {
            panes: new Map(),
            videoOnMap: undefined
        }
    },
    actions: {
        delete(uid: string): void {
            this.panes.delete(uid);
        },
        add(opts: {
            uid: string,
            name?: string,
            component: Component,
            config?: PaneConfig,
            height?: number,
            width?: number,
            x?: number,
            y?: number,
            corner?: PaneCorner,
        }): Pane {
            const width = opts.width ?? PANE_DEFAULT_WIDTH;
            const position = defaultPosition(opts.corner, width);

            const pane: Pane = {
                uid: opts.uid,
                name: opts.name,
                component: markRaw(opts.component),
                config: opts.config || {},
                height: opts.height ?? PANE_DEFAULT_HEIGHT,
                width,
                x: opts.x ?? position.x,
                y: opts.y ?? position.y,
            };
            this.panes.set(opts.uid, pane);
            return pane;
        },
        addAttachment(attachment: Attachment & { url?: string }) {
            this.panes.set(attachment.hash, {
                uid: attachment.hash,
                component: markRaw(FloatingAttachment),
                config: {
                    attachment,
                },
                height: PANE_DEFAULT_HEIGHT,
                width: PANE_DEFAULT_WIDTH,
                ...defaultPosition(),
            })
        },
        addConnection(connection: VideoConnection): void {
            if (connection.feeds.length === 0) throw new Error('Cannot add Stream as it does not have any valid feeds');

            this.panes.set(connection.uuid, {
                uid: connection.uuid,
                name: connection.alias,
                component: markRaw(FloatingVideo),
                config: {
                    type: VideoStoreType.CONNECTION,
                    url: connection.feeds[0].url,
                },
                height: PANE_DEFAULT_HEIGHT,
                width: PANE_DEFAULT_WIDTH,
                ...defaultPosition(),
            })
        },
        addLease(lease: VideoLease): void {
            const uid = `lease-${lease.id}`;

            this.panes.set(uid, {
                uid,
                name: lease.name,
                component: markRaw(FloatingVideo),
                config: {
                    type: VideoStoreType.LEASE,
                    lease: lease.id,
                },
                height: PANE_DEFAULT_HEIGHT,
                width: PANE_DEFAULT_WIDTH,
                ...defaultPosition(),
            })
        },
        async addCOT(uid: string): Promise<void> {
            const mapStore = useMapStore();
            const cot = await mapStore.worker.db.get(uid, {
                mission: true
            });

            if (!cot || !cot.properties || !cot.properties.video || !cot.properties.video.url) {
                return;
            }

            this.panes.set(uid, {
                uid,
                name: cot.properties.callsign,
                component: markRaw(FloatingVideo),
                config: {
                    type: VideoStoreType.COT,
                    url: cot.properties.video.url,
                },
                height: PANE_DEFAULT_HEIGHT,
                width: PANE_DEFAULT_WIDTH,
                ...defaultPosition(),
            })
        }
    }
})
