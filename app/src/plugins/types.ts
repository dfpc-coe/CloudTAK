import type { RouteRecordRaw } from 'vue-router';
import type { MenuItemConfig } from '../stores/modules/menu.ts';

/** A part of CloudTAK itself, registered through the plugin API */
export type CorePlugin = {
    menu: MenuItemConfig;
    /** Children of the `home-menu` route */
    routes?: RouteRecordRaw[];
};
