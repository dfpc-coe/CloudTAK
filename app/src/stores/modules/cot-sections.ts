import type { Component } from 'vue';
import type COT from '../../base/cot.ts';
import type Subscription from '../../base/subscription.ts';
import Registry from './registry.ts';

export type CoTSectionContext = {
    cot: COT;
    /** Whether the user may change the CoT */
    editable: boolean;
    /** The Data Sync the CoT belongs to, if any */
    subscription?: Subscription;
};

export type CoTSectionConfig = {
    /** Unique key, adding a section with a key already in use replaces it */
    key: string;
    /** Position in the Details tab of the CoT view, lowest first */
    order?: number;
    component: Component;
    /** Props and listeners for the component, `{ cot }` by default */
    props?: (ctx: CoTSectionContext) => Record<string, unknown>;
    /** The section is drawn unless this returns false */
    visible?: (cot: COT) => boolean;
    /**
     * Offers the section in the More menu of an editable CoT while the
     * property it edits is unset
     */
    add?: {
        label: string;
        icon: Component;
        /** The CoT property the section edits */
        property: string;
        /** The value the property starts with */
        value: () => unknown;
        visible?: (cot: COT) => boolean;
    };
};

export const cotSections = new Registry<CoTSectionConfig>();
