import type { Component } from 'vue';
import Registry from './registry.ts';

export type QueryPanelConfig = {
    /** Unique key, adding a panel with a key already in use replaces it */
    key: string;
    /** Position in the Query view, lowest first */
    order?: number;
    /** Rendered with the `longitude` and `latitude` of the queried point as props */
    component: Component;
};

export const queryPanels = new Registry<QueryPanelConfig>();
