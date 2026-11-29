import type { MenuItemConfig } from '../stores/modules/menu.ts';

/** A part of CloudTAK itself, registered through the plugin API */
export type CorePlugin = {
    menu: MenuItemConfig;
};
