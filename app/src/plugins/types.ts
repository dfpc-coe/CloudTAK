import type { PluginAPI } from '../../plugin.ts';

/** The parts of the Plugin API that are usable before the map has loaded */
export type CorePluginAPI = Pick<PluginAPI, 'menu' | 'routes' | 'controls' | 'query'> & {
    feature: Pick<PluginAPI['feature'], 'actions'>;
    cot: Pick<PluginAPI['cot'], 'sections'>;
};

/** A part of CloudTAK itself, registered through the Plugin API */
export interface CorePlugin {
    /**
     * Called once at startup, before the router's first navigation and before
     * the map has loaded. Unlike a runtime plugin there is no separate
     * `enable` step: a core plugin is always on
     */
    install(api: CorePluginAPI): void;
}
