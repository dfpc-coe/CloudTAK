import type { CorePlugin, CorePluginAPI } from './types.ts';
import features from './features/index.ts';
import overlays from './overlays/index.ts';
import contacts from './contacts/index.ts';
import basemaps from './basemaps/index.ts';
import missions from './missions/index.ts';
import packages from './packages/index.ts';
import channels from './channels/index.ts';
import videos from './videos/index.ts';
import chats from './chats/index.ts';
import routes from './routes/index.ts';
import files from './files/index.ts';
import iconsets from './iconsets/index.ts';
import connections from './connections/index.ts';
import cotDebugger from './debugger/index.ts';
import server from './server/index.ts';
import history from './history/index.ts';
import settings from './settings/index.ts';
import map from './map/index.ts';
import cot from './cot/index.ts';
import sensors from './sensors/index.ts';
import query from './query/index.ts';

export const corePlugins: CorePlugin[] = [
    features,
    overlays,
    contacts,
    basemaps,
    missions,
    packages,
    channels,
    videos,
    chats,
    routes,
    files,
    iconsets,
    connections,
    cotDebugger,
    server,
    history,
    settings,
    map,
    cot,
    sensors,
    query,
];

export function installCorePlugins(api: CorePluginAPI): void {
    for (const plugin of corePlugins) {
        plugin.install(api);
    }
}
