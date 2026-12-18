<template>
    <MenuTemplate
        name='Mission Subscribers'
        :back='false'
        :border='false'
        :loading='loading'
        :standalone='false'
    >
        <template #buttons>
            <TablerDropdown
                v-if='canInvite'
            >
                <TablerIconButton
                    title='Invite User'
                >
                    <IconPlus
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
                <template #dropdown>
                    <div
                        class='px-2 py-2'
                        style='min-width: 250px;'
                    >
                        <span class='strong'>Invite User</span>
                        <TablerAlert
                            v-if='inviteError'
                            class='mt-2'
                            :err='inviteError'
                            @click.stop
                        />
                        <UserClientSelect
                            v-model='inviteUsername'
                            :input='true'
                            placeholder='Username'
                            :groups='typeof subscription.meta.groups === "string" ? [subscription.meta.groups] : subscription.meta.groups'
                            :exclude-uids='excludeUids'
                            :exclude-callsigns='excludeCallsigns'
                            @click.stop
                            @select='inviteUser($event)'
                        />
                        <button
                            class='btn btn-primary w-100 mt-2'
                            :disabled='!inviteUsername'
                            @click.stop='inviteUser()'
                        >
                            Invite
                        </button>
                    </div>
                </template>
            </TablerDropdown>
        </template>

        <div class='col-12 px-2 py-2'>
            <TablerInput
                v-model='filter'
                icon='search'
                placeholder='Filter'
            />
        </div>

        <Offline v-if='isOffline' />
        <template v-else>
            <TablerAlert
                v-if='userError'
                class='mx-2 mt-2'
                :err='userError'
            />
            <div
                v-if='invites.length'
                class='col-12 px-2 py-2'
            >
                <StandardItem
                    class='d-flex flex-column px-2 py-2'
                    @click='showInvites = !showInvites'
                >
                    <div class='d-flex align-items-center gap-2'>
                        <IconMail
                            :size='24'
                            stroke='1'
                        />
                        <span class='fw-bold'>Pending Invites</span>
                        <TablerBadge
                            class='rounded-pill small ms-auto'
                            background-color='var(--tblr-red-lt)'
                            border-color='var(--tblr-red)'
                            text-color='var(--tblr-red)'
                        >
                            {{ invites.length }}
                        </TablerBadge>
                        <IconChevronDown
                            v-if='!showInvites'
                            :size='20'
                            stroke='1'
                            class='ms-2'
                        />
                        <IconChevronUp
                            v-else
                            :size='20'
                            stroke='1'
                            class='ms-2'
                        />
                    </div>

                    <transition name='menu-overlays-fade'>
                        <div
                            v-if='showInvites'
                            class='mt-2 pt-2 px-3 rounded-3 border cloudtak-accent'
                            @click.stop
                        >
                            <div
                                v-for='invite in invites'
                                :key='invite.invitee'
                                class='d-flex align-items-center justify-content-between mb-2'
                            >
                                <div class='d-flex flex-column'>
                                    <div v-text='invite.invitee' />
                                    <div
                                        class='small text-muted'
                                        v-text='invite.role ? invite.role.name : "Unknown Role"'
                                    />
                                </div>
                                <TablerDelete
                                    label='Revoke Invite'
                                    displaytype='icon'
                                    @delete='removeInvite(invite)'
                                />
                            </div>
                        </div>
                    </transition>
                </StandardItem>
            </div>

            <TablerNone
                v-if='!groups.length'
                :create='false'
                label='No Mission Subscribers'
            />
            <div
                v-for='group of groups'
                v-else
                :key='group.key'
                class='mission-user col-12 px-2 pb-2'
            >
                <StandardItem
                    class='d-flex flex-column px-2 py-2'
                    @click='toggle(group.key)'
                >
                    <div class='mission-user-header d-flex align-items-center gap-2'>
                        <ContactPuck
                            :team='group.team'
                            :size='32'
                        />
                        <div
                            class='flex-grow-1 d-flex flex-column'
                            style='min-width: 0;'
                        >
                            <span
                                class='fw-semibold text-truncate'
                                v-text='group.name'
                            />
                            <span
                                v-if='group.subtitle'
                                class='subheader text-truncate user-select-none'
                                v-text='group.subtitle'
                            />
                        </div>
                        <span
                            class='small text-secondary flex-shrink-0 user-select-none'
                            v-text='group.role ? roleLabels[group.role] : "Mixed Roles"'
                        />
                        <IconChevronUp
                            v-if='expanded === group.key'
                            :size='20'
                            stroke='1'
                            class='flex-shrink-0'
                        />
                        <IconChevronDown
                            v-else
                            :size='20'
                            stroke='1'
                            class='flex-shrink-0'
                        />
                    </div>

                    <transition name='menu-overlays-fade'>
                        <div
                            v-if='expanded === group.key'
                            class='mt-2 rounded-3 border cloudtak-accent cursor-default'
                            @click.stop
                        >
                            <div
                                v-if='canManageRoles'
                                class='px-3 py-2 border-bottom'
                            >
                                <div class='d-flex align-items-center justify-content-between gap-2'>
                                    <span class='subheader'>Role</span>
                                    <select
                                        class='form-select form-select-sm'
                                        style='width: auto;'
                                        :value='group.role'
                                        @change='changeRole(group, $event.target as HTMLSelectElement)'
                                    >
                                        <option
                                            v-if='!group.role'
                                            value=''
                                            disabled
                                        >
                                            Mixed Roles
                                        </option>
                                        <option
                                            v-for='(label, role) of roleLabels'
                                            :key='role'
                                            :value='role'
                                            :disabled='role !== "MISSION_OWNER" && isLastOwnerUser(group)'
                                            v-text='label'
                                        />
                                    </select>
                                </div>
                                <div
                                    v-if='isLastOwnerUser(group)'
                                    class='small text-secondary mt-1'
                                >
                                    This is the only owner. Make someone else an owner before changing this role.
                                </div>
                                <div
                                    v-else-if='group.subs.length > 1'
                                    class='small text-secondary mt-1'
                                    v-text='`Applies to all ${group.subs.length} clients of this user`'
                                />
                            </div>

                            <div
                                v-for='sub of group.subs'
                                :key='sub.clientUid'
                                class='d-flex align-items-center gap-2 px-3 py-2'
                            >
                                <IconBrowser
                                    v-if='isCloudTAK(sub)'
                                    :size='20'
                                    stroke='1'
                                    class='flex-shrink-0'
                                />
                                <IconDeviceMobile
                                    v-else
                                    :size='20'
                                    stroke='1'
                                    class='flex-shrink-0'
                                />
                                <div
                                    class='flex-grow-1 d-flex flex-column'
                                    style='min-width: 0;'
                                >
                                    <span
                                        class='text-truncate'
                                        :title='sub.clientUid'
                                        v-text='clientCallsign(sub) || clientLabel(sub)'
                                    />
                                    <span
                                        class='subheader text-truncate user-select-none'
                                        v-text='clientDetail(sub, group)'
                                    />
                                </div>
                                <TablerIconButton
                                    v-if='details.get(sub.clientUid)?.chatable'
                                    title='Start Chat'
                                    @click.stop='chat(sub, group)'
                                >
                                    <IconMessage
                                        :size='20'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                                <span
                                    v-if='canManageRoles'
                                    :title='isLastOwnerClient(sub) ? "A Data Sync must keep at least one owner" : undefined'
                                >
                                    <TablerDelete
                                        :label='group.subs.length > 1 ? "Remove Client" : "Remove User"'
                                        displaytype='icon'
                                        :size='20'
                                        :disabled='isLastOwnerClient(sub)'
                                        @delete='removeClient(sub)'
                                    />
                                </span>
                            </div>
                        </div>
                    </transition>
                </StandardItem>
            </div>
        </template>
    </MenuTemplate>
</template>

<script setup lang='ts'>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { TablerAlert, TablerBadge, TablerNone, TablerInput, TablerDropdown, TablerIconButton, TablerDelete } from '@tak-ps/vue-tabler';
import { IconPlus, IconMail, IconChevronDown, IconChevronUp, IconMessage, IconBrowser, IconDeviceMobile } from '@tabler/icons-vue';
import type { MissionSubscriptions, Contact as ContactType, MissionInvite, MissionRoleType } from '../../types.ts';
import Subscription from '../../base/subscription.ts';
import ContactManager from '../../base/contact.ts';
import ProfileConfig from '../../base/profile.ts';
import MenuTemplate from '../../components/CloudTAK/util/MenuTemplate.vue';
import StandardItem from '../../components/CloudTAK/util/StandardItem.vue';
import UserClientSelect from '../../components/CloudTAK/util/UserClientSelect.vue';
import ContactPuck from '../../components/CloudTAK/util/ContactPuck.vue';
import Offline from '../../components/util/Offline.vue';
import { useDeviceStore } from '../../stores/device.ts';
import { useMapStore } from '../../stores/map.ts';

type Subscriber = MissionSubscriptions[number];

type ClientDetail = {
    callsign?: string;
    team?: string;
    takv?: string;
    chatable: boolean;
};

type UserGroup = {
    key: string;
    username: string;
    name: string;
    subtitle: string;
    team: string;
    role: MissionRoleType | '';
    subs: Subscriber[];
};

const roleLabels: Record<MissionRoleType, string> = {
    MISSION_OWNER: 'Owner',
    MISSION_SUBSCRIBER: 'Subscriber',
    MISSION_READONLY_SUBSCRIBER: 'Read Only'
};

const props = defineProps<{
    subscription: Subscription
}>();

const router = useRouter();
const deviceStore = useDeviceStore();
const mapStore = useMapStore();
const loading = ref(false);
const filter = ref('');
const subscriptions = ref<MissionSubscriptions>([])
const details = ref<Map<string, ClientDetail>>(new Map());
const invites = ref<MissionInvite[]>([]);
const inviteUsername = ref('');
const inviteError = ref<Error | undefined>();
const userError = ref<Error | undefined>();
const showInvites = ref(false);
const expanded = ref<string | null>(null);

const isOffline = computed(() => !deviceStore.network.isOnline);

const canInvite = computed(() => {
    if (!props.subscription.role) return false;
    return props.subscription.role.type === 'MISSION_OWNER'
        || props.subscription.role.permissions.includes('MISSION_WRITE');
});

const canManageRoles = computed(() => {
    if (!props.subscription.role) return false;
    return props.subscription.role.type === 'MISSION_OWNER'
        || props.subscription.role.permissions.includes('MISSION_SET_ROLE');
});

const excludeUids = computed(() => {
    const uids = subscriptions.value.map(sub => sub.clientUid);
    for (const invite of invites.value) {
        if (invite.type === 'clientUid' && invite.invitee) uids.push(invite.invitee);
    }
    return uids;
});

const excludeCallsigns = computed(() => {
    return invites.value
        .filter(invite => invite.type === 'callsign' && invite.invitee)
        .map(invite => invite.invitee as string);
});

const owners = computed(() => {
    return subscriptions.value.filter((sub) => sub.role.type === 'MISSION_OWNER');
});

const ownerKeys = computed(() => {
    return new Set(owners.value.map((sub) => groupKey(sub)));
});

const groups = computed<UserGroup[]>(() => {
    const map = new Map<string, UserGroup>();

    for (const sub of subscriptions.value) {
        const key = groupKey(sub);
        const group = map.get(key);

        if (group) {
            group.subs.push(sub);
            if (group.role !== sub.role.type) group.role = '';
        } else {
            map.set(key, {
                key,
                username: sub.username,
                name: sub.username || sub.clientUid,
                subtitle: '',
                team: '',
                role: sub.role.type,
                subs: [sub]
            });
        }
    }

    const list = Array.from(map.values());

    for (const group of list) {
        const known = group.subs.map((sub) => details.value.get(sub.clientUid));

        group.team = known.find((detail) => detail?.team)?.team || '';
        group.subtitle = group.subs.length > 1
            ? `${group.subs.length} clients`
            : clientCallsign(group.subs[0]) || clientLabel(group.subs[0]);
    }

    const needle = filter.value.trim().toLowerCase();
    if (!needle) return list;

    return list.filter((group) => {
        return group.name.toLowerCase().includes(needle)
            || group.subs.some((sub) => clientCallsign(sub).toLowerCase().includes(needle));
    });
});

onMounted(async () => {
    await fetchSubscriptions();
});

async function inviteUser(selection?: { callsign: string } | ContactType) {
    const invitee = (selection ? selection.callsign : inviteUsername.value).trim();
    if (!invitee) return;

    inviteError.value = undefined;

    const pending = excludeCallsigns.value.some(c => c.toLowerCase() === invitee.toLowerCase());
    if (pending) {
        inviteError.value = new Error(`${invitee} has already been invited`);
        return;
    }

    try {
        await props.subscription.invite(invitee);
        inviteUsername.value = '';
    } catch (err) {
        inviteError.value = err instanceof Error ? err : new Error(String(err));
    }

    await fetchSubscriptions();
}

function groupKey(sub: Subscriber): string {
    return sub.username ? `user:${sub.username}` : `client:${sub.clientUid}`;
}

function toggle(key: string) {
    expanded.value = expanded.value === key ? null : key;
}

function isLastOwnerUser(group: UserGroup): boolean {
    return ownerKeys.value.size === 1 && ownerKeys.value.has(group.key);
}

function isLastOwnerClient(sub: Subscriber): boolean {
    return owners.value.length === 1 && sub.role.type === 'MISSION_OWNER';
}

function isCloudTAK(sub: Subscriber): boolean {
    return sub.clientUid.startsWith('ANDROID-CloudTAK-');
}

function clientCallsign(sub: Subscriber): string {
    return details.value.get(sub.clientUid)?.callsign || '';
}

function clientLabel(sub: Subscriber): string {
    if (isCloudTAK(sub)) return 'CloudTAK';
    return details.value.get(sub.clientUid)?.takv || `Client ${sub.clientUid.slice(-6)}`;
}

function clientDetail(sub: Subscriber, group: UserGroup): string {
    const joined = new Date(sub.createTime);

    return [
        clientCallsign(sub) ? clientLabel(sub) : '',
        group.role ? '' : roleLabels[sub.role.type],
        isNaN(joined.getTime()) ? '' : `Joined ${joined.toLocaleDateString()}`
    ].filter(Boolean).join(' \u00b7 ');
}

function chat(sub: Subscriber, group: UserGroup) {
    const callsign = clientCallsign(sub) || group.name;
    router.push(`/menu/chats/new?callsign=${encodeURIComponent(callsign)}&uid=${encodeURIComponent(sub.clientUid)}`);
}

async function removeClient(sub: Subscriber) {
    userError.value = undefined;

    try {
        await props.subscription.removeUser(sub.clientUid);
    } catch (err) {
        userError.value = err instanceof Error ? err : new Error(String(err));
    }

    await fetchSubscriptions();
}

async function changeRole(group: UserGroup, select: HTMLSelectElement) {
    const role = select.value as MissionRoleType;
    if (role === group.role) return;
    userError.value = undefined;

    try {
        await props.subscription.changeRole({
            clientUid: group.subs[0].clientUid,
            username: group.username
        }, role);
    } catch (err) {
        select.value = group.role;
        userError.value = err instanceof Error ? err : new Error(String(err));
    }

    await fetchSubscriptions();
}

async function removeInvite(invite: MissionInvite) {
    if (!invite.invitee) return;
    await props.subscription.deleteInvite({
        type: invite.type || 'callsign',
        invitee: invite.invitee
    });
    await fetchSubscriptions();
}

async function fetchSubscriptions() {
    if (isOffline.value) return;
    loading.value = true;
    try {
        subscriptions.value = await props.subscription.subscriptions();
        details.value = await loadDetails(subscriptions.value);
        if (canInvite.value) {
            invites.value = await props.subscription.invites();
        }
    } catch (err) {
        console.error(err);
    } finally {
        loading.value = false;
    }
}

async function loadDetails(subs: MissionSubscriptions): Promise<Map<string, ClientDetail>> {
    const next = new Map<string, ClientDetail>();

    const username = (await ProfileConfig.get('username'))?.value;
    const selfUid = username ? `ANDROID-CloudTAK-${username}` : '';

    await Promise.all(subs.map(async (sub) => {
        try {
            if (sub.clientUid === selfUid) {
                const callsign = (await ProfileConfig.get('tak_callsign'))?.value;
                const team = (await ProfileConfig.get('tak_group'))?.value;

                next.set(sub.clientUid, {
                    callsign: callsign ? String(callsign) : undefined,
                    team: team ? String(team) : undefined,
                    chatable: false
                });
                return;
            }

            const contact = await ContactManager.from(sub.clientUid);
            const cot = await mapStore.worker.db.get(sub.clientUid);
            const endpoint = cot?.properties.contact?.endpoint;

            next.set(sub.clientUid, {
                callsign: contact?.callsign || undefined,
                team: contact?.team || undefined,
                takv: contact?.takv || undefined,
                chatable: Boolean(endpoint)
            });
        } catch (err) {
            console.error(err);
        }
    }));

    return next;
}
</script>
