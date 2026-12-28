import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = reactive({
    coordFormat: 'dd',
    gpsCoordinates: { lat: -41.28664, lng: 174.77557 },
    map: { on: vi.fn(), off: vi.fn() },
    _map: undefined,
});

vi.mock('../../../stores/map.ts', () => ({ useMapStore: () => store }));

import GPSPanelCoordinates from './GPSPanelCoordinates.vue';

/** jsdom lays nothing out, so say how wide the text is and how much room it has */
function measured(room: number, width: () => number): void {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(room);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(width);
}

function readout() {
    const wrapper = mount(GPSPanelCoordinates, {
        global: { stubs: { TablerDropdown: { template: '<div><slot /></div>' } } }
    });
    return { wrapper, text: wrapper.find<HTMLElement>('[data-test="coordinates"]') };
}

describe('the coordinates in the GPS panel', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.stubGlobal('ResizeObserver', class {
            observe(): void {}
            disconnect(): void {}
        });
        store.coordFormat = 'dd';
        vi.spyOn(window, 'getComputedStyle').mockReturnValue({ fontSize: '12.8px' } as CSSStyleDeclaration);
    });

    it('keep the panel\'s size where they fit', async () => {
        measured(194, () => 156);
        const { wrapper, text } = readout();
        await flushPromises();

        expect(text.element.style.fontSize).toBe('');
        wrapper.unmount();
    });

    it('are set smaller where a long format would be cut off, and return to size after', async () => {
        measured(194, () => store.coordFormat === 'dms' ? 218 : 156);
        const { wrapper, text } = readout();

        store.coordFormat = 'dms';
        await flushPromises();
        expect(text.element.style.fontSize).toBe('11.3px');

        store.coordFormat = 'dd';
        await flushPromises();
        expect(text.element.style.fontSize).toBe('');
        wrapper.unmount();
    });
});
