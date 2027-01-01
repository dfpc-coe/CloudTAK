import { shallowRef, computed } from 'vue';
import type { ComputedRef } from 'vue';

/**
 * A keyed, ordered list that plugins add to and remove from
 */
export default class Registry<T extends { key: string; order?: number }> {
    private all = shallowRef<T[]>([]);
    private sealed = new Map<string, T>();

    /** Every item, lowest `order` first; items without an order follow in the order they were added */
    items: ComputedRef<T[]> = computed(() => {
        return [...this.all.value].sort((a, b) => {
            const pa = a.order ?? Number.POSITIVE_INFINITY;
            const pb = b.order ?? Number.POSITIVE_INFINITY;
            return pa === pb ? 0 : pa - pb;
        });
    });

    /** Add an item, replacing any item with the same key */
    add(item: T): void {
        const index = this.all.value.findIndex((i) => i.key === item.key);
        this.all.value = index === -1 ? [...this.all.value, item] : this.all.value.with(index, item);
    }

    /**
     * Make the items added so far permanent: removing one restores it
     * should a later item have replaced it, and otherwise does nothing
     */
    seal(): void {
        for (const item of this.all.value) this.sealed.set(item.key, item);
    }

    remove(key: string): void {
        const sealed = this.sealed.get(key);

        this.all.value = sealed
            ? this.all.value.map((i) => i.key === key ? sealed : i)
            : this.all.value.filter((i) => i.key !== key);
    }
}
