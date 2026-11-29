import type { RouteRecordRaw } from 'vue-router';
import type { MenuItemConfig } from '../stores/modules/menu.ts';
import type { ControlConfig } from '../stores/modules/controls.ts';

/** A part of CloudTAK itself, registered through the plugin API */
export type CorePlugin = {
    menu?: MenuItemConfig;
    /** Children of the `home-menu` route */
    routes?: RouteRecordRaw[];
    /** Map controls, in display order */
    controls?: ControlConfig[];
};
