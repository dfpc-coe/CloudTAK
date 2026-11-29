import { ref, shallowRef, computed, toRaw, markRaw, isRef } from 'vue';
import type { Component, Ref, ShallowRef, ComputedRef } from "vue";
import ProfileConfig from '../../base/profile.ts';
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

/**
 * Badge following a live count, hidden at zero and capped at 99+.
 * The source is subscribed to the first time the badge is displayed
 */
export function countBadge(source: () => {
    subscribe(observer: { next: (count: number) => void, error: (err: unknown) => void }): unknown
}): () => string | undefined {
    const count = ref(0);
    let subscribed = false;

    return () => {
        if (!subscribed) {
            subscribed = true;

            source().subscribe({
                next: (value) => { count.value = value; },
                error: (err) => {
                    console.error('Menu badge count failed', err);
                    subscribed = false;
                }
            });
        }

        if (count.value <= 0) return undefined;
        return count.value > 99 ? '99+' : String(count.value);
    };
}

function resolveBadge(badge?: MenuBadge): string | undefined {
    const value = typeof badge === 'function' ? badge() : (isRef(badge) ? badge.value : badge);
    return value || undefined;
}

/**
 * Manage Pluggable Menu
 */
export default class MenuManager {
    filter: Ref<string>;
    preferredLayout: Ref<'list' | 'tiles'>;
    isSystemAdmin: Ref<boolean>;
    isAgencyAdmin: Ref<boolean>;
    menuItems: ShallowRef<MenuItemConfig[]>;
    private sealed = new Map<string, MenuItemConfig>();
    preferenceOrder: Ref<Profile['menu_order']>;
    items: ComputedRef<MenuItem[]>;
    filteredItems: ComputedRef<MenuItem[]>;

    constructor() {
        this.filter = ref('');
        this.isSystemAdmin = ref(false);
        this.isAgencyAdmin = ref(false);
        this.preferenceOrder = ref([]);
        this.menuItems = shallowRef([]);

        const storedLayoutPref = typeof window !== 'undefined' ? localStorage.getItem('cloudtak-menu-layout') : null;
        this.preferredLayout = ref<'list' | 'tiles'>(storedLayoutPref === 'tiles' ? 'tiles' : 'list');

        this.items = this.buildItems();
        this.filteredItems = this.buildFilteredItems();
    }

    async init() {
        this.filter.value = '';

        const isSystemAdmin = await ProfileConfig.get('system_admin');
        this.isSystemAdmin.value = isSystemAdmin?.value ?? false;

        const isAgencyAdmin = await ProfileConfig.get('agency_admin');
        this.isAgencyAdmin.value = (isAgencyAdmin?.value && isAgencyAdmin.value.length > 0) || false;

        try {
            const menuOrder = await ProfileConfig.get('menu_order');
            this.preferenceOrder.value = menuOrder?.value || [];
        } catch (e) {
            console.error('Failed to load menu order', e);
        }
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
            const order = next.order ?? this.menuItems.value[index].order;
            this.menuItems.value = this.menuItems.value.with(index, { ...next, order });
        }
    }

    /**
     * Make the items added so far permanent: removing one restores it
     * should a later item have replaced it, and otherwise does nothing
     */
    seal() {
        for (const item of this.menuItems.value) {
            this.sealed.set(item.key, item);
        }
    }

    removeMenuItem(key: string) {
        const sealed = this.sealed.get(key);

        if (sealed) {
            this.menuItems.value = this.menuItems.value.map(i => i.key === key ? sealed : i);
            return;
        }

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
