<template>
    <div>
        <div class='card-header'>
            <TablerIconButton
                title='Back'
                @click='router.push("/admin/user")'
            >
                <IconCircleArrowLeft
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>

            <div class='card-title d-flex align-items-center'>
                <StatusDot
                    :dark='true'
                    :status='user.active ? "Success" : "Unknown"'
                />
                <span
                    class='mx-2'
                    v-text='route.params.user'
                />
                <CertificateChannelsBadge
                    class='ms-2'
                    :certificate='user.certificate'
                />
                <CertificateBadge
                    class='ms-2'
                    :certificate='user.certificate'
                    expired-label='Expired Certificate'
                />
            </div>

            <div class='ms-auto btn-list'>
                <TablerIconButton
                    v-if='!edit && !error'
                    title='Edit User'
                    @click='edit = true'
                >
                    <IconSettings
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerRefreshButton
                    :loading='loading'
                    @click='fetchUserLoading'
                />
            </div>
        </div>
        <div class='card-body'>
            <TablerLoading v-if='loading' />
            <TablerError
                v-else-if='error'
                :err='error'
            >
                <template #advanced='{ body }'>
                    <CopyField
                        mode='pre'
                        :model-value='body'
                    />
                </template>
            </TablerError>
            <template v-else-if='edit'>
                <div class='col-12 pb-4'>
                    <TablerToggle
                        v-model='user.system_admin'
                        label='System Administrator'
                    />
                </div>

                <div class='col-12 pb-4'>
                    <TablerToggle
                        v-model='user.disabled'
                        label='Disabled'
                    />
                    <div class='text-muted small'>
                        A disabled user keeps their data but can no longer log in - all of their login sessions are removed
                    </div>
                </div>

                <div
                    v-if='user.oidc_sub'
                    class='col-12 pb-4'
                >
                    <TablerToggle
                        v-model='unlinkSSO'
                        label='Unlink SSO Identity'
                    />
                    <div class='text-muted small'>
                        The next SSO login with this email address is linked in its place - for a user that was recreated at the Identity Provider
                    </div>
                </div>

                <div class='col-12 d-flex align-items-center'>
                    <button
                        class='btn btn-secondary'
                        @click='fetchUserLoading'
                    >
                        Cancel
                    </button>

                    <div class='ms-auto'>
                        <button
                            class='btn btn-primary'
                            @click='saveUser'
                        >
                            Save
                        </button>
                    </div>
                </div>

                <div class='col-12 border border-danger rounded p-3 mt-4'>
                    <div class='subheader text-danger'>
                        Erase User Data
                    </div>
                    <div class='text-muted small py-2'>
                        Irreversibly deletes the user and everything they own - settings, credentials, files, chats, features,
                        overlays, video leases, imports, basemaps, iconsets, forms, form responses, events &amp; devices.
                        Connections, Layers &amp; Data Syncs created by the user are retained with their author cleared.
                    </div>
                    <TablerInput
                        v-model='eraseConfirm'
                        label='Type the username to confirm'
                        :placeholder='String(route.params.user)'
                    />
                    <div class='d-flex pt-2'>
                        <div class='ms-auto'>
                            <button
                                class='btn btn-danger'
                                :disabled='eraseConfirm !== String(route.params.user)'
                                @click='eraseUser'
                            >
                                Erase User Data
                            </button>
                        </div>
                    </div>
                </div>
            </template>
            <template v-else>
                <div class='datagrid'>
                    <template v-for='ele in getRemainingKeys(user)'>
                        <div
                            v-if='user[ele]'
                            class='datagrid-item'
                        >
                            <div
                                class='datagrid-title'
                                v-text='ele'
                            />

                            <template v-if='ele === "agency_admin"'>
                                <div
                                    class='datagrid-content'
                                    v-text='user.agency_admin.length ? user.agency_admin : "None"'
                                />
                            </template>
                            <template v-else-if='ele === "username"'>
                                <CopyField
                                    :model-value='user.username'
                                />
                            </template>
                            <template v-else>
                                <div
                                    class='datagrid-content'
                                    v-text='user[ele]'
                                />
                            </template>
                        </div>
                    </template>
                </div>

                <div
                    class='col-lg-12 cloudtak-hover py-2 mt-2 cursor-pointer d-flex align-items-center'
                    @click='opened.has("certificate") ? opened.delete("certificate") : opened.add("certificate")'
                >
                    <IconChevronDown v-if='opened.has("certificate")' />
                    <IconChevronRight v-else />

                    <span class='mx-2 user-select-none'>TAK Certificate</span>
                    <div class='ms-auto d-flex align-items-center gap-2'>
                        <CertificateBadge
                            :certificate='user.certificate'
                            expired-label='Expired Certificate'
                        />
                        <CertificateChannelsBadge :certificate='user.certificate' />
                    </div>
                </div>

                <div
                    v-if='opened.has("certificate")'
                    class='col-lg-12 card-body border rounded'
                >
                    <div
                        v-if='!user.certificate'
                        class='text-muted text-center py-2'
                    >
                        No valid certificate is stored for this user - one will be issued on their next password login
                    </div>
                    <div
                        v-else
                        class='datagrid'
                    >
                        <CertificateInfo :certificate='user.certificate' />
                    </div>
                </div>

                <div
                    class='col-lg-12 cloudtak-hover py-2 mt-2 cursor-pointer'
                    @click='opened.has("tak") ? opened.delete("tak") : opened.add("tak")'
                >
                    <IconChevronDown v-if='opened.has("tak")' />
                    <IconChevronRight v-else />

                    <span class='mx-2 user-select-none'>TAK Broadcast</span>
                </div>

                <div
                    v-if='opened.has("tak")'
                    class='col-lg-12 card-body border rounded'
                >
                    <div class='datagrid'>
                        <template v-for='ele in getTAKKeys(user)'>
                            <div
                                v-if='user[ele]'
                                class='datagrid-item'
                            >
                                <div
                                    class='datagrid-title'
                                    v-text='ele'
                                />

                                <template v-if='ele === "tak_loc"'>
                                    <CopyField
                                        :model-value='user.tak_loc ? user.tak_loc.coordinates.map(c => Math.round(c * 1000000) / 1000000).join(",") : "Unset"'
                                    />
                                </template>
                                <template v-else>
                                    <div
                                        class='datagrid-content'
                                        v-text='user[ele]'
                                    />
                                </template>
                            </div>
                        </template>
                    </div>
                </div>

                <div
                    class='col-lg-12 cloudtak-hover py-2 mt-2 cursor-pointer'
                    @click='opened.has("display") ? opened.delete("display") : opened.add("display")'
                >
                    <IconChevronDown v-if='opened.has("display")' />
                    <IconChevronRight v-else />

                    <span class='mx-2 user-select-none'>Display Settings</span>
                </div>
                <div
                    v-if='opened.has("display")'
                    class='col-lg-12 card-body border rounded'
                >
                    <div class='datagrid'>
                        <template v-for='ele in getDisplayKeys(user)'>
                            <div
                                v-if='user[ele]'
                                class='datagrid-item'
                            >
                                <div
                                    class='datagrid-title'
                                    v-text='ele'
                                />
                                <div
                                    class='datagrid-content'
                                    v-text='user[ele]'
                                />
                            </div>
                        </template>
                    </div>
                </div>

                <div
                    class='col-lg-12 cloudtak-hover py-2 mt-2 cursor-pointer'
                    @click='opened.has("fusion") ? opened.delete("fusion") : opened.add("fusion")'
                >
                    <IconChevronDown v-if='opened.has("fusion")' />
                    <IconChevronRight v-else />

                    <span class='mx-2 user-select-none'>Fused Sensors</span>
                </div>
                <div
                    v-if='opened.has("fusion")'
                    class='col-lg-12 card-body border rounded'
                >
                    <div class='text-muted text-center py-2'>
                        No fused sensors recorded
                    </div>
                </div>

                <AdminUserChannels :username='String(route.params.user)' />

                <AdminUserSession :username='String(route.params.user)' />
            </template>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { server } from '../../std.ts';
import type { User } from '../../types.ts';
import CopyField from '../CloudTAK/util/CopyField.vue';
import StatusDot from '../util/StatusDot.vue';
import CertificateBadge from '../util/CertificateBadge.vue';
import CertificateChannelsBadge from '../util/CertificateChannelsBadge.vue';
import CertificateInfo from '../util/CertificateInfo.vue';
import AdminUserChannels from './AdminUserChannels.vue';
import AdminUserSession from './AdminUserSession.vue';
import {
    TablerInput,
    TablerLoading,
    TablerToggle,
    TablerIconButton,
    TablerRefreshButton
} from '@tak-ps/vue-tabler';
import {
    IconSettings,
    IconChevronDown,
    IconChevronRight,
    IconCircleArrowLeft,
} from '@tabler/icons-vue'

import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()

async function fetchUser(): Promise<User> {
    const res = await server.GET(`/api/user/{:username}`, {
        params: {
            path: {
                ":username": String(route.params.user)
            }
        }
    });

    if (res.error) throw new Error(res.error.message);
    if (!res.data) throw new Error('User not found');

    return res.data;
}

const opened = ref<Set<string>>(new Set());

const loading = ref(false);
const error = ref<Error | undefined>();
const edit = ref(false);
const unlinkSSO = ref(false);
const eraseConfirm = ref('');
const user = ref<User>(await fetchUser());

const getRemainingKeys = <T extends object>(obj: T) => Object.keys(obj).filter((key) => {
    return !key.startsWith('display') && !key.startsWith('tak') && key !== 'certificate';
}) as Array<keyof T>

const getDisplayKeys = <T extends object>(obj: T) => Object.keys(obj).filter((key) => {
    return key.startsWith('display');
}) as Array<keyof T>

const getTAKKeys = <T extends object>(obj: T) => Object.keys(obj).filter((key) => {
    return key.startsWith('tak');
}) as Array<keyof T>

async function saveUser(): Promise<void> {
    edit.value = false;
    loading.value = true;
    error.value = undefined;

    const res = await server.PATCH(`/api/user/{:username}`, {
        params: {
            path: {
                ":username": String(route.params.user)
            }
        },
        body: {
            system_admin: user.value.system_admin,
            disabled: user.value.disabled,
            oidc_sub: unlinkSSO.value ? null : undefined
        }
    });

    unlinkSSO.value = false;

    if (res.error) {
        error.value = new Error(res.error.message);
        edit.value = true;
    }

    if (res.data) user.value = res.data;

    loading.value = false;
}

async function eraseUser(): Promise<void> {
    loading.value = true;
    error.value = undefined;

    const res = await server.DELETE(`/api/user/{:username}`, {
        params: {
            path: {
                ":username": String(route.params.user)
            },
            query: {
                username: eraseConfirm.value
            }
        }
    });

    loading.value = false;

    if (res.error) {
        error.value = new Error(res.error.message);
        return;
    }

    router.push('/admin/user');
}

async function fetchUserLoading(): Promise<void> {
    error.value = undefined;
    edit.value = false;
    eraseConfirm.value = '';
    loading.value = true;
    user.value = await fetchUser();
    loading.value = false;
}
</script>
