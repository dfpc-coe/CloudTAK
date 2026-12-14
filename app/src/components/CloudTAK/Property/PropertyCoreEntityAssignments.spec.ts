import { flushPromises, mount } from '@vue/test-utils';
import type { VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GET = vi.fn();
const POST = vi.fn();
const PATCH = vi.fn();
const DELETE = vi.fn();

vi.mock('../../../std.ts', () => ({
    server: {
        GET: (...args: unknown[]) => GET(...args),
        POST: (...args: unknown[]) => POST(...args),
        PATCH: (...args: unknown[]) => PATCH(...args),
        DELETE: (...args: unknown[]) => DELETE(...args),
    }
}));

vi.mock('../../../base/group.ts', () => ({
    default: { list: async () => [{ bitpos: 1 }] }
}));

import PropertyCoreEntityAssignments from './PropertyCoreEntityAssignments.vue';
import AssignmentFields from './PropertyCoreEntityAssignmentFields.vue';

function assignment(id: string, name: string, parent: string | null = null) {
    return {
        id,
        created: '2026-01-01T00:00:00.000Z',
        updated: '2026-01-01T00:00:00.000Z',
        event: 'event-1',
        uid: null,
        parent,
        name,
        role: '',
        remarks: '',
    };
}

const contactList = {
    data: {
        total: 2,
        items: [
            { username: 'jane@example.com', name: 'Jane Doe', tak_callsign: '' },
            { username: 'sam@example.com', name: 'Sam Hill', tak_callsign: '' },
        ],
    },
    error: undefined,
};

let assignmentList: unknown = { data: { total: 0, items: [] }, error: undefined };

async function render(edit = true) {
    assignmentList = {
        data: {
            total: 3,
            items: [
                assignment('a', 'Jane'),
                assignment('b', 'Sam', 'a'),
                assignment('c', 'Kim', 'b'),
            ],
        },
        error: undefined,
    };

    const wrapper = mount(PropertyCoreEntityAssignments, {
        attachTo: document.body,
        props: { event: 'event-1', name: 'Wildfire', edit },
    });

    await flushPromises();

    return wrapper;
}

async function openChart(wrapper: VueWrapper): Promise<void> {
    await wrapper.find('[title="Open Chart"]').trigger('click');
    await flushPromises();
}

function fire(el: Element, type: string): void {
    el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
}

function block(name: string): HTMLElement {
    const blocks = [...document.body.querySelectorAll<HTMLElement>('.hasty-node__block')];
    return blocks.find((el) => el.textContent?.includes(name))!;
}

describe('PropertyCoreEntityAssignments', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        vi.clearAllMocks();
        GET.mockImplementation(async (url: string) => url === '/api/contact' ? contactList : assignmentList);
    });

    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('lists Assignments and opens the chart in a window', async () => {
        const wrapper = await render();

        expect(document.body.querySelector('.hasty')).toBeNull();
        expect(wrapper.text()).toContain('Reports to Jane');

        await openChart(wrapper);

        expect(document.body.querySelector('.modal .modal-xl .hasty')).not.toBeNull();
        expect(document.body.querySelectorAll('.hasty-node__block').length).toBe(4);
        expect(wrapper.text()).toContain('Reports to Jane');

        (document.body.querySelector('.modal [title="Close Window"]') as HTMLElement).click();
        await flushPromises();

        expect(document.body.querySelector('.modal')).toBeNull();
    });

    it('saves who an Assignment reports to when it is dragged', async () => {
        await openChart(await render());

        PATCH.mockResolvedValue({ data: assignment('c', 'Kim', 'a'), error: undefined });

        fire(block('Kim'), 'dragstart');
        fire(block('Jane'), 'dragover');
        fire(block('Jane'), 'drop');
        await flushPromises();

        expect(PATCH.mock.calls[0][1].body).toEqual({ parent: 'a' });

        fire(block('Kim'), 'dragstart');
        fire(block('Wildfire'), 'dragover');
        fire(block('Wildfire'), 'drop');
        await flushPromises();

        expect(PATCH.mock.calls[1][1].body).toEqual({ parent: null });
    });

    it('puts a dragged Assignment back when the save fails', async () => {
        await openChart(await render());

        PATCH.mockResolvedValue({ data: undefined, error: { message: 'Nope' } });

        fire(block('Kim'), 'dragstart');
        fire(block('Jane'), 'dragover');
        fire(block('Jane'), 'drop');
        await flushPromises();

        expect(block('Sam').closest('.hasty-node')!.textContent).toContain('Kim');
        expect(document.body.textContent).toContain('Nope');
    });

    it('adds an Assignment beneath the block it was added from', async () => {
        await openChart(await render());

        POST.mockResolvedValue({ data: assignment('d', 'Alex', 'b'), error: undefined });

        const modal = document.body.querySelector('.modal')!;
        (modal.querySelector('[title="Add Assignment reporting to Sam"]') as HTMLElement).click();
        await flushPromises();

        const input = modal.querySelector('input[placeholder="Jane Doe"]') as HTMLInputElement;
        input.value = 'Alex';
        fire(input, 'input');
        await flushPromises();

        (modal.querySelector('.assignment-chart-editor [title="Save Assignment"]') as HTMLElement).click();
        await flushPromises();

        expect(POST.mock.calls[0][1].body).toMatchObject({ name: 'Alex', parent: 'b' });
        expect(block('Sam').closest('.hasty-node')!.textContent).toContain('Alex');
    });

    it('does not offer an Assignment or anyone beneath it as who it reports to', async () => {
        const wrapper = await render();

        await wrapper.findAll('[title="Edit Assignment"]')[1].trigger('click');

        const options = wrapper.findAll('select option').map((option) => option.text());
        expect(options).toEqual(['Nobody', 'Jane']);
    });

    it('moves reports up when an Assignment is removed', async () => {
        const wrapper = await render();

        DELETE.mockResolvedValue({ data: { status: 200, message: 'Assignment Deleted' }, error: undefined });

        await wrapper.findAll('[title="Edit Assignment"]')[1].trigger('click');
        await wrapper.find('[title="Remove Assignment"]').trigger('click');
        await flushPromises();

        expect(wrapper.text()).not.toContain('Sam');
        expect(wrapper.text()).toContain('Reports to Jane');
    });

    it('jumps to an Assignment from the search in the list and the chart', async () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;

        const wrapper = await render();

        await wrapper.find('[title="Find Assignment"]').trigger('click');
        await flushPromises();

        const search = document.body.querySelector('.dropdown-menu input') as HTMLInputElement;
        search.value = 'ki';
        fire(search, 'input');
        await flushPromises();

        const results = document.body.querySelectorAll<HTMLElement>('.assignment-search-list .cloudtak-hover');
        expect([...results].map((el) => el.textContent?.trim())).toEqual(['Kim']);

        results[0].click();
        await flushPromises();

        expect(scroll).toHaveBeenCalledTimes(1);
        expect(wrapper.find('.assignment-row.assignment-found').text()).toContain('Kim');

        await openChart(wrapper);

        (document.body.querySelector('.modal [title="Find Assignment"]') as HTMLElement).click();
        await flushPromises();
        [...document.body.querySelectorAll<HTMLElement>('.assignment-search-list .cloudtak-hover')]
            .find((el) => el.textContent?.includes('Sam'))!.click();
        await flushPromises();

        expect(document.body.querySelector('.modal .assignment-chart-block.assignment-found')!.textContent).toContain('Sam');

        wrapper.unmount();
    });

    it('hides Users who already hold another Assignment', async () => {
        const wrapper = mount(AssignmentFields, {
            attachTo: document.body,
            props: {
                modelValue: { name: '', uid: '', parent: '', role: '', remarks: '' },
                channels: [1],
                assigned: ['jane@example.com'],
            },
        });

        await flushPromises();
        await wrapper.find('[aria-label="Select a User"]').trigger('click');
        await flushPromises();

        expect(document.body.textContent).toContain('Sam Hill');
        expect(document.body.textContent).not.toContain('Jane Doe');

        wrapper.unmount();
    });

    it('is read only without edit', async () => {
        const wrapper = await render(false);

        expect(wrapper.find('[title="Add Assignment"]').exists()).toBe(false);
        expect(wrapper.find('[title="Edit Assignment"]').exists()).toBe(false);

        await openChart(wrapper);

        expect(document.body.querySelectorAll('.hasty-node__block').length).toBe(4);
        expect(document.body.querySelector('.modal [title="Edit Assignment"]')).toBeNull();
        expect(document.body.querySelector('.hasty-node__block[draggable="true"]')).toBeNull();
    });
});
