import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';

const GET = vi.hoisted(() => vi.fn());
vi.mock('../../std.ts', () => ({ server: { GET }, std: vi.fn(), stdurl: (p: string) => new URL(p, 'https://tak.example.com') }));
vi.mock('../../stores/float.ts', () => ({ useFloatStore: () => ({ addAttachment: vi.fn() }) }));

import PropertyAttachments from './PropertyAttachments.vue';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A marker with attachments, on a server which takes 50ms to answer */
function marker(hashes: string[]) {
    GET.mockImplementation(async (_: string, opts: { params: { query: { hash: string[] } } }) => {
        const wanted = [...opts.params.query.hash];
        await wait(50);
        return {
            data: {
                total: wanted.length,
                items: wanted.map((hash) => ({ hash, ext: '.pdf', name: `${hash}.pdf`, size: 1, created: '2026-01-01T00:00:00Z' }))
            }
        };
    });

    const model = ref(hashes);
    const writes: string[][] = [];
    const wrapper = mount(defineComponent(() => () => h(PropertyAttachments, {
        modelValue: model.value,
        'onUpdate:modelValue': (value: string[]) => {
            writes.push(value);
            model.value = value;
        }
    })));

    return { wrapper, model, writes };
}

describe('PropertyAttachments, a list which changes while it is being fetched', () => {
    it('writes nothing back when a file is added', async () => {
        const { wrapper, model, writes } = marker(['a']);
        await wait(10);
        model.value = ['a', 'b'];
        await wait(300);

        expect(writes).toEqual([]);
        expect(model.value).toEqual(['a', 'b']);
        wrapper.unmount();
    });

    it('does not bring back a file which was removed elsewhere', async () => {
        const { wrapper, model, writes } = marker(['a', 'b']);
        await wait(10);
        model.value = ['a'];
        await wait(300);

        expect(writes).toEqual([]);
        expect(model.value).toEqual(['a']);
        wrapper.unmount();
    });
});
