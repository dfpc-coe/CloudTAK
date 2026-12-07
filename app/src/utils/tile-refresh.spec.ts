import { describe, it, expect, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { refreshSourceTiles, tileRefreshTransform } from './tile-refresh.ts';

describe('tile-refresh', () => {
    it('leaves ordinary tile requests on the default cache mode', () => {
        expect(tileRefreshTransform('https://example.com/1/2/3.png', 'Tile')).toEqual({
            url: 'https://example.com/1/2/3.png'
        });
    });

    it('bypasses the HTTP cache for tiles requested during a refresh', () => {
        const seen: unknown[] = [];

        const map = {
            getSource: () => ({}),
            refreshTiles: vi.fn(() => {
                seen.push(tileRefreshTransform('https://example.com/1/2/3.png', 'Tile'));
                seen.push(tileRefreshTransform('https://example.com/sprite.png', 'SpriteImage'));
            })
        } as unknown as MapLibreMap;

        refreshSourceTiles(map, '1');

        expect(map.refreshTiles).toHaveBeenCalledWith('1');
        expect(seen).toEqual([
            { url: 'https://example.com/1/2/3.png', cache: 'reload' },
            { url: 'https://example.com/sprite.png' }
        ]);

        expect(tileRefreshTransform('https://example.com/1/2/3.png', 'Tile')).toEqual({
            url: 'https://example.com/1/2/3.png'
        });
    });

    it('resets after a failed refresh and skips missing sources', () => {
        const refreshTiles = vi.fn(() => { throw new Error('boom'); });

        expect(() => refreshSourceTiles({ getSource: () => ({}), refreshTiles } as unknown as MapLibreMap, '1')).toThrow('boom');
        expect(tileRefreshTransform('https://example.com/1/2/3.png', 'Tile')).toEqual({
            url: 'https://example.com/1/2/3.png'
        });

        refreshTiles.mockClear();
        refreshSourceTiles({ getSource: () => undefined, refreshTiles } as unknown as MapLibreMap, '2');
        expect(refreshTiles).not.toHaveBeenCalled();
    });
});
