import { shallowRef, computed, markRaw, toValue } from 'vue';
import type { Component, ShallowRef, ComputedRef, MaybeRefOrGetter } from 'vue';

/** The panel holding CloudTAK's own map controls */
export const CONTROL_GROUP_MAP = 'map';

/** The panel shared by controls that do not name a group */
export const CONTROL_GROUP_PLUGINS = 'plugins';

export type ControlBadge = {
    /** Accessible description of what the badge is signalling */
    label: string;
    /** Short text such as a count, a plain dot is drawn without it */
    text?: string;
    /** CSS colour of the badge, red by default */
    color?: string;
};

export type ControlConfig = {
    /** Unique key, adding a control with a key already in use replaces it */
    key: string;
    /**
     * Controls sharing a group are drawn together in one panel, each group
     * being a physically separate panel in the control column. `map` joins
     * CloudTAK's own controls, any other key creates or joins that panel.
     * Defaults to the shared `plugins` panel
     */
    group?: string;
    /**
     * Position, lowest first. CloudTAK's own controls use 100, 200, ...
     * in display order; controls without an order follow in the order they
     * were added. A panel sits at the position of its first control
     */
    order?: number;
    /** Rendered with `size`, `stroke` and `color` props, as Tabler icons accept */
    icon: Component;
    /** Tooltip and accessible name */
    title: MaybeRefOrGetter<string>;
    /** Short text drawn under the icon */
    label?: MaybeRefOrGetter<string | undefined>;
    /** Draws the icon in the highlight colour */
    active?: MaybeRefOrGetter<boolean>;
    /** Icon colour, taking precedence over `active` */
    color?: MaybeRefOrGetter<string | undefined>;
    /** The control is not drawn while this is false */
    visible?: MaybeRefOrGetter<boolean>;
    badge?: MaybeRefOrGetter<ControlBadge | undefined>;
    onClick: () => void | Promise<void>;
};

/** A control as displayed, with its reactive options resolved */
export type Control = {
    key: string;
    icon: Component;
    title: string;
    label?: string;
    color?: string;
    badge?: ControlBadge;
    onClick: () => void | Promise<void>;
};

export type ControlGroup = {
    key: string;
    controls: Control[];
};

/**
 * Manage the pluggable control column on the left of the map
 */
export default class ControlManager {
    controls: ShallowRef<ControlConfig[]>;
    private sealed = new Map<string, ControlConfig>();
    groups: ComputedRef<ControlGroup[]>;

    constructor() {
        this.controls = shallowRef([]);
        this.groups = this.buildGroups();
    }

    private buildGroups(): ComputedRef<ControlGroup[]> {
        return computed(() => {
            const position = (control: ControlConfig) => control.order ?? Number.POSITIVE_INFINITY;

            const sorted = [...this.controls.value].sort((a, b) => {
                const pa = position(a);
                const pb = position(b);
                return pa === pb ? 0 : pa - pb;
            });

            const groups = new Map<string, ControlGroup>();

            for (const control of sorted) {
                if (control.visible !== undefined && !toValue(control.visible)) continue;

                const key = control.group || CONTROL_GROUP_PLUGINS;
                let group = groups.get(key);
                if (!group) {
                    group = { key, controls: [] };
                    groups.set(key, group);
                }

                group.controls.push({
                    key: control.key,
                    icon: control.icon,
                    title: toValue(control.title),
                    label: toValue(control.label) || undefined,
                    color: toValue(control.color) || (toValue(control.active) ? '#1E90FF' : undefined),
                    badge: toValue(control.badge) || undefined,
                    onClick: control.onClick,
                });
            }

            return Array.from(groups.values());
        });
    }

    addControl(control: ControlConfig) {
        const next = { ...control, icon: markRaw(control.icon) };
        const index = this.controls.value.findIndex(c => c.key === control.key);

        if (index === -1) {
            this.controls.value = [...this.controls.value, next];
        } else {
            const order = next.order ?? this.controls.value[index].order;
            this.controls.value = this.controls.value.with(index, { ...next, order });
        }
    }

    /**
     * Make the controls added so far permanent: removing one restores it
     * should a later control have replaced it, and otherwise does nothing
     */
    seal() {
        for (const control of this.controls.value) {
            this.sealed.set(control.key, control);
        }
    }

    removeControl(key: string) {
        const sealed = this.sealed.get(key);

        if (sealed) {
            this.controls.value = this.controls.value.map(c => c.key === key ? sealed : c);
            return;
        }

        this.controls.value = this.controls.value.filter(c => c.key !== key);
    }
}
