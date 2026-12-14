<template>
    <PropertySection
        label='Assignments'
        :count='assignments.length'
    >
        <template #actions>
            <AssignmentSearch
                v-if='assignments.length'
                :assignments='assignments'
                @select='jumpTo'
            />
            <TablerIconButton
                title='Open Chart'
                @click.stop='popped = true'
            >
                <IconHierarchy2
                    :size='20'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerIconButton
                v-if='props.edit'
                title='Add Assignment'
                @click.stop='addAssignment()'
            >
                <IconPlus
                    :size='20'
                    stroke='1'
                />
            </TablerIconButton>
        </template>

        <TablerLoading
            v-if='loading'
            :compact='true'
            desc='Loading Assignments'
        />
        <template v-else>
            <TablerAlert
                v-if='error && !popped'
                :err='error'
            />

            <TablerNone
                v-if='!assignments.length && (!creating || popped)'
                label='No Assignments'
                class='pb-4'
                :compact='true'
                :create='false'
            />

            <div
                v-for='assignment of assignments'
                :key='assignment.id'
                class='rounded mb-2 px-2 py-2 assignment-row'
                :class='{
                    "cloudtak-hover-fill": editing !== assignment.id || popped,
                    "assignment-found": found === assignment.id,
                }'
                :data-assignment='assignment.id'
            >
                <template v-if='editing === assignment.id && !popped'>
                    <div class='d-flex align-items-center mb-2'>
                        <div class='subheader user-select-none'>
                            Assignment
                        </div>
                        <div class='ms-auto d-flex align-items-center flex-nowrap'>
                            <TablerIconButton
                                title='Save Assignment'
                                :disabled='saving'
                                @click='saveDraft'
                            >
                                <IconCheck
                                    :size='18'
                                    stroke='1'
                                />
                            </TablerIconButton>
                            <TablerIconButton
                                title='Remove Assignment'
                                :disabled='saving'
                                @click='discardDraft'
                            >
                                <IconTrash
                                    :size='18'
                                    stroke='1'
                                />
                            </TablerIconButton>
                        </div>
                    </div>

                    <AssignmentFields
                        v-model='draft'
                        :channels='props.channels'
                        :assigned='assigned'
                        :parents='parents'
                    />
                </template>

                <div
                    v-else
                    class='d-flex align-items-center'
                >
                    <IconUser
                        :size='18'
                        stroke='1'
                        class='me-2 flex-shrink-0'
                    />
                    <div
                        class='flex-fill'
                        style='min-width: 0;'
                    >
                        <div class='text-truncate'>
                            <span v-text='assignment.name' />
                            <span
                                v-if='assignment.role'
                                class='text-muted ms-1'
                                v-text='`- ${assignment.role}`'
                            />
                        </div>
                        <div
                            v-if='subtitle(assignment)'
                            class='small text-muted text-truncate'
                            v-text='subtitle(assignment)'
                        />
                    </div>

                    <TablerIconButton
                        v-if='props.edit'
                        title='Edit Assignment'
                        @click='startEditing(assignment)'
                    >
                        <IconPencil
                            :size='18'
                            stroke='1'
                        />
                    </TablerIconButton>
                </div>
            </div>

            <div
                v-if='creating && !popped'
                class='rounded mb-2 px-2 py-2'
            >
                <div class='d-flex align-items-center mb-2'>
                    <div class='subheader user-select-none'>
                        Assignment
                    </div>
                    <div class='ms-auto d-flex align-items-center flex-nowrap'>
                        <TablerIconButton
                            title='Save Assignment'
                            :disabled='saving'
                            @click='saveDraft'
                        >
                            <IconCheck
                                :size='18'
                                stroke='1'
                            />
                        </TablerIconButton>
                        <TablerIconButton
                            title='Discard Assignment'
                            :disabled='saving'
                            @click='discardDraft'
                        >
                            <IconTrash
                                :size='18'
                                stroke='1'
                            />
                        </TablerIconButton>
                    </div>
                </div>

                <AssignmentFields
                    v-model='draft'
                    :channels='props.channels'
                    :assigned='assigned'
                    :parents='parents'
                />
            </div>

            <TablerModal
                v-if='popped'
                size='xl'
                @close='popped = false'
            >
                <div
                    style='height: 50px;'
                    class='d-flex align-items-center px-3 border-bottom flex-shrink-0'
                >
                    <IconHierarchy2
                        :size='20'
                        stroke='1'
                        class='me-2'
                    />
                    <div
                        class='fw-bold text-truncate'
                        v-text='props.name ? `${props.name} - Assignments` : "Assignments"'
                    />
                    <div class='ms-auto d-flex align-items-center gap-1'>
                        <AssignmentSearch
                            v-if='assignments.length'
                            :assignments='assignments'
                            @select='jumpTo'
                        />
                        <TablerIconButton
                            title='Close Window'
                            @click='popped = false'
                        >
                            <IconX
                                :size='24'
                                stroke='1'
                            />
                        </TablerIconButton>
                    </div>
                </div>
                <div
                    class='assignment-chart d-flex'
                >
                    <div
                        v-if='creating || editing'
                        class='assignment-chart-editor px-2 py-2'
                    >
                        <div class='d-flex align-items-center mb-2'>
                            <div
                                class='subheader user-select-none'
                                v-text='creating ? "New Assignment" : "Assignment"'
                            />
                            <div class='ms-auto d-flex align-items-center flex-nowrap'>
                                <TablerIconButton
                                    title='Save Assignment'
                                    :disabled='saving'
                                    @click='saveDraft'
                                >
                                    <IconCheck
                                        :size='18'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                                <TablerIconButton
                                    v-if='editing'
                                    title='Cancel'
                                    :disabled='saving'
                                    @click='cancelDraft'
                                >
                                    <IconX
                                        :size='18'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                                <TablerIconButton
                                    :title='creating ? "Discard Assignment" : "Remove Assignment"'
                                    :disabled='saving'
                                    @click='discardDraft'
                                >
                                    <IconTrash
                                        :size='18'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                            </div>
                        </div>

                        <TablerAlert
                            v-if='error'
                            :err='error'
                        />

                        <AssignmentFields
                            v-model='draft'
                            :channels='props.channels'
                            :assigned='assigned'
                            :parents='parents'
                        />
                    </div>

                    <div
                        v-else-if='error'
                        class='assignment-chart-editor'
                    >
                        <TablerAlert :err='error' />
                    </div>

                    <div
                        class='assignment-chart-canvas position-relative overflow-hidden'
                    >
                        <HastyTeam
                            ref='chart'
                            :model-value='tree'
                            :readonly='!props.edit'
                            :accept='rejectExternal'
                            :min-zoom='0.2'
                            label='Assignment chart'
                            @move='moveAssignment'
                        >
                            <template #block='{ node, readonly }'>
                                <div
                                    class='card assignment-chart-block'
                                    :class='{
                                        "border-primary": node.assignment && editing === node.assignment.id,
                                        "assignment-found": node.assignment && found === node.assignment.id,
                                    }'
                                >
                                    <div class='d-flex align-items-center px-2 py-2'>
                                        <component
                                            :is='node.assignment ? IconUser : IconFlag'
                                            :size='20'
                                            stroke='1'
                                            class='me-2 flex-shrink-0'
                                        />
                                        <div
                                            class='flex-fill'
                                            style='min-width: 0;'
                                        >
                                            <div
                                                class='text-truncate'
                                                :class='{ "fw-bold": !node.assignment }'
                                                v-text='node.assignment ? node.assignment.name : (props.name || "Event")'
                                            />
                                            <div
                                                v-if='node.assignment && node.assignment.role'
                                                class='small text-muted text-truncate'
                                                v-text='node.assignment.role'
                                            />
                                        </div>
                                        <template v-if='!readonly'>
                                            <TablerIconButton
                                                :title='node.assignment ? `Add Assignment reporting to ${node.assignment.name}` : "Add Assignment"'
                                                @click='addAssignment(node.assignment?.id)'
                                            >
                                                <IconPlus
                                                    :size='18'
                                                    stroke='1'
                                                />
                                            </TablerIconButton>
                                            <TablerIconButton
                                                v-if='node.assignment'
                                                title='Edit Assignment'
                                                @click='startEditing(node.assignment)'
                                            >
                                                <IconPencil
                                                    :size='18'
                                                    stroke='1'
                                                />
                                            </TablerIconButton>
                                        </template>
                                    </div>
                                </div>
                            </template>
                        </HastyTeam>
                    </div>
                </div>
            </TablerModal>
        </template>
    </PropertySection>
</template>

<script setup lang='ts'>
/**
 * PropertyCoreEntityAssignments - the people managing a Core Event in a
 * role (ie: IC, JAG), as a list with a chart of who reports to whom.
 * Each row is its own API resource so edits save immediately rather than
 * through the parent's PATCH
 */

import { ref, computed, watch, nextTick, onBeforeUnmount, useTemplateRef } from 'vue';
import { HastyTeam } from '@tak-ps/vue-hasty-team';
import type { HastyNode } from '@tak-ps/vue-hasty-team';
import { server } from '../../../std.ts';
import type { CoreEntityAssignment, CoreEntityAssignmentInput } from '../../../types.ts';
import PropertySection from '../util/PropertySection.vue';
import AssignmentFields from './PropertyCoreEntityAssignmentFields.vue';
import AssignmentSearch from './PropertyCoreEntityAssignmentSearch.vue';
import {
    TablerNone,
    TablerAlert,
    TablerModal,
    TablerLoading,
    TablerIconButton,
} from '@tak-ps/vue-tabler';
import {
    IconX,
    IconFlag,
    IconUser,
    IconPlus,
    IconTrash,
    IconPencil,
    IconCheck,
    IconHierarchy2,
} from '@tabler/icons-vue';

type ChartBlock = {
    id: string;
    /** null for the Event at the top of the chart */
    assignment: CoreEntityAssignment | null;
};

const props = defineProps<{
    /** Core Event to list Assignments for */
    event: string;
    /** Name of the Event - the top of the chart */
    name?: string;
    /** Channel bitpositions of the Event - their members can be assigned */
    channels?: Array<number>;
    edit?: boolean;
}>();

const popped = ref(false);
const chart = useTemplateRef<{ fit(): void; focus?(id: string): boolean }>('chart');

const found = ref<string | null>(null);
let foundTimer: ReturnType<typeof setTimeout> | undefined;

onBeforeUnmount(() => {
    clearTimeout(foundTimer);
});

const loading = ref(true);
const saving = ref(false);
const error = ref<Error | undefined>();
const assignments = ref<Array<CoreEntityAssignment>>([]);

const editing = ref<string | null>(null);
const creating = ref(false);
const draft = ref<CoreEntityAssignmentInput>(emptyDraft());

watch(() => props.event, async () => {
    creating.value = false;
    editing.value = null;
    draft.value = emptyDraft();
    await listAssignments();
}, { immediate: true });

const tree = computed<HastyNode<ChartBlock>>(() => {
    const ids = new Set(assignments.value.map((assignment) => assignment.id));
    const children = new Map<string | null, Array<CoreEntityAssignment>>();

    for (const assignment of assignments.value) {
        const parent = assignment.parent && ids.has(assignment.parent) ? assignment.parent : null;
        children.set(parent, [...(children.get(parent) || []), assignment]);
    }

    const seen = new Set<string>();

    const build = (assignment: CoreEntityAssignment): HastyNode<ChartBlock> => {
        seen.add(assignment.id);

        return {
            self: { id: assignment.id, assignment },
            children: (children.get(assignment.id) || [])
                .filter((child) => !seen.has(child.id))
                .map(build),
        };
    };

    const root: HastyNode<ChartBlock> = {
        self: { id: props.event, assignment: null },
        children: (children.get(null) || []).map(build),
    };

    for (const assignment of assignments.value) {
        if (!seen.has(assignment.id)) root.children.push(build(assignment));
    }

    return root;
});

/** Assignments the one being edited can report to - not itself nor anyone beneath it */
const parents = computed(() => {
    const excluded = new Set<string>();

    if (editing.value) {
        excluded.add(editing.value);

        let grew = true;
        while (grew) {
            grew = false;

            for (const assignment of assignments.value) {
                if (assignment.parent && excluded.has(assignment.parent) && !excluded.has(assignment.id)) {
                    excluded.add(assignment.id);
                    grew = true;
                }
            }
        }
    }

    return assignments.value
        .filter((assignment) => !excluded.has(assignment.id))
        .map((assignment) => ({ id: assignment.id, name: assignment.name, role: assignment.role }));
});

/** Usernames assigned by an Assignment other than the one being edited */
const assigned = computed(() => {
    return assignments.value
        .filter((assignment) => assignment.uid && assignment.id !== editing.value)
        .map((assignment) => String(assignment.uid));
});

function emptyDraft(parent = ''): CoreEntityAssignmentInput {
    return { name: '', uid: '', parent, role: '', remarks: '' };
}

function toBody(input: CoreEntityAssignmentInput) {
    return {
        name: input.name.trim(),
        uid: input.uid.trim() || null,
        parent: input.parent || null,
        role: input.role.trim(),
        remarks: input.remarks.trim(),
    };
}

function subtitle(assignment: CoreEntityAssignment): string {
    const parent = assignments.value.find((other) => other.id === assignment.parent);

    return [
        assignment.uid,
        parent ? `Reports to ${parent.name}` : '',
        assignment.remarks,
    ].filter(Boolean).join(' · ');
}

async function jumpTo(id: string): Promise<void> {
    clearTimeout(foundTimer);
    found.value = id;
    foundTimer = setTimeout(() => { found.value = null; }, 3000);

    await nextTick();

    if (popped.value) {
        if (!chart.value?.focus?.(id)) chart.value?.fit();
    } else {
        document.querySelector(`.assignment-row[data-assignment="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
}

function rejectExternal(): boolean {
    return false;
}

async function listAssignments(): Promise<void> {
    loading.value = true;
    error.value = undefined;

    try {
        const res = await server.GET('/api/core/event/{:event}/assignment', {
            params: {
                path: { ':event': props.event },
                query: {
                    limit: 100,
                    page: 0,
                    order: 'asc',
                    sort: 'created',
                    filter: '',
                }
            }
        });

        if (res.error) throw new Error(res.error.message);

        assignments.value = res.data.items;
    } catch (err) {
        assignments.value = [];
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    loading.value = false;
}

function addAssignment(parent?: string): void {
    creating.value = true;
    editing.value = null;
    draft.value = emptyDraft(parent);
}

function startEditing(assignment: CoreEntityAssignment): void {
    creating.value = false;
    editing.value = assignment.id;
    draft.value = {
        name: assignment.name,
        uid: assignment.uid || '',
        parent: assignment.parent || '',
        role: assignment.role,
        remarks: assignment.remarks,
    };
}

function cancelDraft(): void {
    creating.value = false;
    editing.value = null;
    draft.value = emptyDraft();
}

async function saveDraft(): Promise<void> {
    saving.value = true;
    error.value = undefined;

    try {
        if (editing.value) {
            const id = editing.value;

            const res = await server.PATCH('/api/core/event/{:event}/assignment/{:assignment}', {
                params: { path: { ':event': props.event, ':assignment': id } },
                body: toBody(draft.value),
            });

            if (res.error) throw new Error(res.error.message);

            assignments.value = assignments.value.map((assignment) => {
                return assignment.id === id ? res.data : assignment;
            });
        } else {
            const res = await server.POST('/api/core/event/{:event}/assignment', {
                params: { path: { ':event': props.event } },
                body: toBody(draft.value),
            });

            if (res.error) throw new Error(res.error.message);

            assignments.value.push(res.data);
        }

        cancelDraft();
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    saving.value = false;
}

/** Discards a new Assignment, removes an existing one - whoever reported to it moves up */
async function discardDraft(): Promise<void> {
    const id = editing.value;

    if (!id) {
        cancelDraft();
        return;
    }

    saving.value = true;
    error.value = undefined;

    try {
        const res = await server.DELETE('/api/core/event/{:event}/assignment/{:assignment}', {
            params: { path: { ':event': props.event, ':assignment': id } },
        });

        if (res.error) throw new Error(res.error.message);

        const removed = assignments.value.find((assignment) => assignment.id === id);

        assignments.value = assignments.value
            .filter((assignment) => assignment.id !== id)
            .map((assignment) => {
                return assignment.parent === id ? { ...assignment, parent: removed?.parent ?? null } : assignment;
            });

        cancelDraft();
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    saving.value = false;
}

async function moveAssignment(move: { id: string; parentId: string }): Promise<void> {
    const parent = move.parentId === props.event ? null : move.parentId;
    const previous = assignments.value;

    error.value = undefined;

    assignments.value = previous.map((assignment) => {
        return assignment.id === move.id ? { ...assignment, parent } : assignment;
    });

    if (editing.value === move.id) draft.value.parent = parent || '';

    try {
        const res = await server.PATCH('/api/core/event/{:event}/assignment/{:assignment}', {
            params: { path: { ':event': props.event, ':assignment': move.id } },
            body: { parent },
        });

        if (res.error) throw new Error(res.error.message);
    } catch (err) {
        assignments.value = previous;
        error.value = err instanceof Error ? err : new Error(String(err));
    }
}
</script>

<style>
.assignment-chart {
    height: calc(100vh - 12rem);
    min-height: 320px;
}

.assignment-chart-canvas {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
}

.assignment-found {
    outline: 2px solid var(--tblr-primary);
    outline-offset: 1px;
}

.assignment-chart-block {
    width: 240px;
}

.assignment-chart-editor {
    flex: 0 0 340px;
    overflow-y: auto;
    border-right: var(--tblr-border-width) solid var(--tblr-border-color);
}
</style>
