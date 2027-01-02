<template>
    <div>
        <div class='card-header'>
            <h3 class='card-title'>
                API Tokens
            </h3>

            <div class='ms-auto btn-list'>
                <TablerIconButton
                    title='New Token'
                    @click='token = true'
                >
                    <IconPlus
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerRefreshButton
                    title='Refresh'
                    :loading='loading'
                    @click='fetch'
                />
            </div>
        </div>

        <div style='min-height: 20vh; margin-bottom: 60px'>
            <div class='col-12 px-2 py-2'>
                <TablerInput
                    v-model='paging.filter'
                    icon='search'
                    placeholder='Filter'
                />
            </div>

            <TablerLoading v-if='loading' />
            <TablerNone
                v-else-if='!list.items.length'
                :create='false'
                label='No Tokens'
            />
            <div
                v-else
                class='table-responsive'
            >
                <table class='table table-hover card-table table-vcenter cursor-pointer'>
                    <thead>
                        <tr>
                            <th>Token Name</th>
                            <th>Scopes</th>
                            <th>Created By</th>
                            <th>Created</th>
                            <th>Updated</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr
                            v-for='t in list.items'
                            :key='t.id'
                            @click='token = t'
                        >
                            <td v-text='t.name' />
                            <td>
                                <TablerBadge
                                    v-for='permission in t.permissions'
                                    :key='permission'
                                    text-color='var(--tblr-body-color)'
                                    class='me-1'
                                >
                                    <code v-text='permission' />
                                </TablerBadge>
                                <span
                                    v-if='!t.permissions.length'
                                    class='text-secondary fst-italic'
                                >None</span>
                            </td>
                            <td>
                                <span
                                    v-if='t.username'
                                    v-text='t.username'
                                />
                                <span
                                    v-else
                                    class='text-secondary fst-italic'
                                >Unknown</span>
                            </td>
                            <td>
                                <Time
                                    :date='+new Date(t.created)'
                                    format='short'
                                />
                            </td>
                            <td>
                                <Time
                                    :date='+new Date(t.updated)'
                                    format='short'
                                />
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
        <div
            class='position-absolute bottom-0 w-100'
            style='height: 60px;'
        >
            <TablerTableFooter
                :limit='paging.limit'
                :total='list.total'
                @page='paging.page = $event'
            />
        </div>

        <TokenModal
            v-if='token'
            :token='token'
            @close='token = undefined'
            @refresh='fetch'
        />
    </div>
</template>

<script setup lang='ts'>
import { ref, watch, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { server } from '../../../std.ts';
import type { ETLConnectionTokenList, ETLConnectionToken } from '../../../types.ts';
import TokenModal from './TokenModal.vue';
import {
    IconPlus,
} from '@tabler/icons-vue';
import {
    TablerInput,
    TablerBadge,
    TablerLoading,
    TablerIconButton,
    TablerRefreshButton,
    TablerNone,
    TablerTableFooter,
} from '@tak-ps/vue-tabler';
import Time from '../../util/Time.vue';

const route = useRoute();

const loading = ref(true);
const token = ref<ETLConnectionToken | true | undefined>();
const error = ref<Error | undefined>();
const paging = ref({
    filter: '',
    limit: 10,
    page: 0
});

const list = ref<ETLConnectionTokenList> ({
    total: 0,
    items: []
});

watch(paging.value, async () => {
    await fetch();
});

onMounted(async () => {
    await fetch();
});

async function fetch() {
    token.value = undefined;
    error.value = undefined;
    loading.value = true;

    try {
        const { data, error: serverError } = await server.GET('/api/connection/{:connectionid}/token', {
            params: {
                path: {
                    ':connectionid': Number(route.params.connectionid)
                },
                query: {
                    limit: paging.value.limit,
                    page: paging.value.page,
                    order: 'asc',
                    sort: 'created',
                    filter: paging.value.filter
                }
            }
        });

        if (serverError) throw new Error(serverError.message);

        list.value = data;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        loading.value = false;
    }
}
</script>
