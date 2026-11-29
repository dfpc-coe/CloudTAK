import { ref, shallowRef, computed, toRaw, markRaw, isRef } from 'vue';
import type { Component, Ref, ShallowRef, ComputedRef } from "vue";
import {
    IconBug,
    IconMap,
    IconFiles,
    IconUsers,
    IconVideo,
    IconPhoto,
    IconRoute,
    IconMapPin,
    IconMessage,
    IconNetwork,
    IconPackages,
    IconSettings,
    IconCloudPin,
    IconServerCog,
    IconBoxMultiple,
    IconAffiliate,
    IconHistory,
} from '@tabler/icons-vue';
import ProfileConfig from '../../base/profile.ts';
import ContactManager from '../../base/contact.ts';
import Chatroom from '../../base/chatroom.ts';
import type { Profile } from '../../types.ts';
import { isNativePlatform } from '../../utils/capacitor.ts';

/** Fixed text, or a ref or getter that is followed as its value changes */
export type MenuBadge = string | Ref<string | undefined> | (() => string | undefined);

export type MenuItemConfig = {
    /** Unique key, adding an item with a key already in the menu replaces it */
    key: string;
    label: string;
    /** A path starting with `/` or the name of a registered route */
    route: string;
    routeExternal?: boolean;
    tooltip: string;
    description?: string;
    icon: Component;
    badge?: MenuBadge;
    /**
     * Default position, lowest first. CloudTAK's own items use 100, 200, ...
     * in display order; items without an order follow in the order they were added.
     * An order the user has saved takes precedence
     */
    order?: number;
    visibility?: string;
    requiresSystemAdmin?: boolean;
    requiresAgencyAdmin?: boolean;
};

/** A menu item as displayed, with its badge resolved */
export type MenuItem = Omit<MenuItemConfig, 'badge'> & { badge?: string };

function countBadge(count: number): string | undefined {
    if (count <= 0) return undefined;
    return count > 99 ? '99+' : String(count);
}

function resolveBadge(badge?: MenuBadge): string | undefined {
    const value = typeof badge === 'function' ? badge() : (isRef(badge) ? badge.value : badge);
    return value || undefined;
}

/**
 * Manage Pluggable Menu
 */
export default class MenuManager {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mapStore: any;
    filter: Ref<string>;
    preferredLayout: Ref<'list' | 'tiles'>;
    onlineContactsCount: Ref<number>;
    unreadChatsCount: Ref<number>;
    isSystemAdmin: Ref<boolean>;
    isAgencyAdmin: Ref<boolean>;
    menuItems: ShallowRef<MenuItemConfig[]>;
    preferenceOrder: Ref<Profile['menu_order']>;
    items: ComputedRef<MenuItem[]>;
    filteredItems: ComputedRef<MenuItem[]>;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(mapStore: any) {
        this.mapStore = mapStore;
        this.filter = ref('');
        this.onlineContactsCount = ref(0);
        this.unreadChatsCount = ref(0);
        this.isSystemAdmin = ref(false);
        this.isAgencyAdmin = ref(false);
        this.preferenceOrder = ref([]);
        this.menuItems = shallowRef(this.baseMenuItems.map((item, i) => ({
            ...item,
            icon: markRaw(item.icon),
            order: (i + 1) * 100
        })));

        const storedLayoutPref = typeof window !== 'undefined' ? localStorage.getItem('cloudtak-menu-layout') : null;
        this.preferredLayout = ref<'list' | 'tiles'>(storedLayoutPref === 'tiles' ? 'tiles' : 'list');

        this.items = this.buildItems();
        this.filteredItems = this.buildFilteredItems();
    }

    async init() {
        const isSystemAdmin = await ProfileConfig.get('system_admin');
        this.isSystemAdmin.value = isSystemAdmin?.value ?? false;

        const isAgencyAdmin = await ProfileConfig.get('agency_admin');
        this.isAgencyAdmin.value = (isAgencyAdmin?.value && isAgencyAdmin.value.length > 0) || false;

        try {
            const menuOrder = await ProfileConfig.get('menu_order');
            if (menuOrder && menuOrder.value) {
                this.preferenceOrder.value = menuOrder.value;
            }
        } catch (e) {
            console.error('Failed to load menu order', e);
        }

        ContactManager.liveCount().subscribe((count) => {
            this.onlineContactsCount.value = count;
        });

        Chatroom.liveUnreadCount().subscribe((count) => {
            this.unreadChatsCount.value = count;
        });
    }

    private get baseMenuItems(): MenuItemConfig[] {
        return [
            {
                key: 'features',
                label: 'Features',
                route: '/menu/features',
                tooltip: 'Features',
                description: 'Saved features, events, and devices',
                icon: IconMapPin,
            },
            {
                key: 'overlays',
                label: 'Overlays',
                route: '/menu/overlays',
                tooltip: 'Overlays',
                description: 'Toggle and configure data overlays',
                icon: IconBoxMultiple,
            },
            {
                key: 'contacts',
                label: 'Contacts',
                route: '/menu/contacts',
                tooltip: 'Contacts',
                description: 'Manage and search for contacts',
                icon: IconUsers,
                badge: () => countBadge(this.onlineContactsCount.value),
            },
            {
                key: 'basemaps',
                label: 'BaseMaps',
                route: '/menu/basemaps',
                tooltip: 'Basemaps',
                description: 'Switch between available basemaps',
                icon: IconMap,
            },
            {
                key: 'missions',
                label: 'Data Sync',
                route: '/menu/missions',
                tooltip: 'Data Sync',
                description: 'Real-Time Datasets',
                icon: IconCloudPin,
            },
            {
                key: 'packages',
                label: 'Data Package',
                route: '/menu/packages',
                tooltip: 'Data Packages',
                description: 'Create and share Data Packages',
                icon: IconPackages,
            },
            {
                key: 'channels',
                label: 'Channels',
                route: '/menu/channels',
                tooltip: 'Channels',
                description: 'Join and manage Data Channels',
                icon: IconAffiliate,
            },
            {
                key: 'videos',
                label: 'Videos',
                route: '/menu/videos',
                tooltip: 'Videos',
                description: 'Access live and recorded video feeds',
                icon: IconVideo,
            },
            {
                key: 'chats',
                label: 'Chats',
                route: '/menu/chats',
                tooltip: 'Chats',
                description: 'Open chat threads and history',
                icon: IconMessage,
                badge: () => countBadge(this.unreadChatsCount.value),
            },
            {
                key: 'routes',
                label: 'Routes',
                route: '/menu/routes',
                tooltip: 'Routes',
                description: 'Plan and manage route overlays',
                icon: IconRoute,
            },
            {
                key: 'files',
                label: 'Files',
                route: '/menu/files',
                tooltip: 'Files',
                description: 'Browse your uploaded and offline files',
                icon: IconFiles,
            },
            {
                key: 'iconsets',
                label: 'Iconsets',
                route: '/menu/iconsets',
                tooltip: 'Iconsets',
                description: 'Customize Icons',
                icon: IconPhoto,
            },
            {
                key: 'connections',
                label: 'Connections',
                route: '/menu/connections',
                tooltip: 'Connections (Admin)',
                description: 'Manage Integrations',
                icon: IconNetwork,
                badge: 'A',
                requiresAgencyAdmin: true,
            },
            {
                key: 'debugger',
                label: 'COT Debugger',
                route: '/menu/debugger',
                tooltip: 'Debugger (Admin)',
                description: 'Inspect and debug COT traffic',
                icon: IconBug,
                badge: 'A',
                requiresSystemAdmin: true,
            },
            {
                key: 'server',
                label: 'Admin',
                route: '/admin',
                routeExternal: true,
                tooltip: 'Admin',
                description: 'Manage CloudTAK administration and server settings.',
                icon: IconServerCog,
                badge: 'A',
                requiresSystemAdmin: true,
            },
            {
                key: 'history',
                label: 'History',
                route: '/menu/history',
                tooltip: 'History',
                description: 'Breadcrumb trails and track history',
                icon: IconHistory,
            },
            {
                key: 'settings',
                label: 'Settings',
                route: '/menu/settings',
                tooltip: 'Display Settings',
                description: 'Adjust personal display preferences.',
                icon: IconSettings,
            },
        ];
    }

    private buildItems(): ComputedRef<MenuItem[]> {
        return computed(() => {
            const native = isNativePlatform();

            const position = (item: MenuItemConfig) => item.order ?? Number.POSITIVE_INFINITY;

            let combined = [...this.menuItems.value].sort((a, b) => {
                const pa = position(a);
                const pb = position(b);
                return pa === pb ? 0 : pa - pb;
            }).filter((item) => {
                if (item.routeExternal && native) return false;
                if (item.requiresSystemAdmin && !this.isSystemAdmin.value) return false;
                if (item.requiresAgencyAdmin && !(this.isAgencyAdmin.value || this.isSystemAdmin.value)) return false;
                return true;
            });

            if (this.preferenceOrder.value.length > 0) {
                const ordered: MenuItemConfig[] = [];
                const map = new Map(combined.map(i => [i.key, i]));

                for (const pref of this.preferenceOrder.value) {
                    if (map.has(pref.key)) {
                        ordered.push({ ...map.get(pref.key)!, visibility: pref.visibility ?? 'full' });
                        map.delete(pref.key);
                    }
                }

                for (const item of map.values()) {
                    ordered.push({ ...item, visibility: 'full' });
                }
                combined = ordered;
            } else {
                combined = combined.map(item => ({ ...item, visibility: 'full' }));
            }

            return combined.map((item) => ({ ...item, badge: resolveBadge(item.badge) }));
        });
    }

    private buildFilteredItems(): ComputedRef<MenuItem[]> {
        return computed(() => {
            const term = this.filter.value.trim().toLowerCase();
            if (!term) return this.items.value;

            return this.items.value.filter((item) => {
                const label = item.label.toLowerCase();
                const tooltip = item.tooltip.toLowerCase();
                const description = item.description?.toLowerCase() ?? '';

                return (
                    label.includes(term)
                    || tooltip.includes(term)
                    || description.includes(term)
                );
            });
        });
    }

    setLayout(mode: 'list' | 'tiles') {
        this.preferredLayout.value = mode;

        if (typeof window !== 'undefined') {
            localStorage.setItem('cloudtak-menu-layout', mode);
        }
    }

    addMenuItem(item: MenuItemConfig) {
        const next = { ...item, icon: markRaw(item.icon) };
        const index = this.menuItems.value.findIndex(i => i.key === item.key);

        if (index === -1) {
            this.menuItems.value = [...this.menuItems.value, next];
        } else {
            this.menuItems.value = this.menuItems.value.with(index, next);
        }
    }

    removeMenuItem(key: string) {
        this.menuItems.value = this.menuItems.value.filter(i => i.key !== key);
    }

    async setOrder(keys: string[]) {
        const orderMap = new Map(this.preferenceOrder.value.map(p => [p.key, p]));
        const newOrder = keys.map(k => {
            const existing = orderMap.get(k);
            return existing ? { ...toRaw(existing) } : { key: k, visibility: 'full' as const };
        });

        this.preferenceOrder.value = newOrder;
        const config = new ProfileConfig('menu_order', newOrder);
        await config.commit(newOrder);
    }

    async setVisibility(key: string, visible: "full" | "partial" | "hidden") {
        const index = this.preferenceOrder.value.findIndex(p => p.key === key);
        if (index !== -1) {
            this.preferenceOrder.value[index].visibility = visible;
        } else {
            // Need to reconstruct the full order to save it properly
            // We can iterate the current items (which are ordered as per UI) and update the target key
            const currentItems = this.items.value;
            this.preferenceOrder.value = currentItems.map(item => ({
                key: item.key,
                visibility: (item.key === key ? visible : (item.visibility || 'full')) as "full" | "partial" | "hidden"
            }));
        }

        const rawOrder = this.preferenceOrder.value.map(p => toRaw(p));
        const config = new ProfileConfig('menu_order', rawOrder);
        await config.commit(rawOrder);
    }
}
