<template>
    <MenuTemplate
        name='Mission Chats'
        :zindex='0'
        :back='false'
        :border='false'
        :standalone='false'
        :scroll='false'
    >
        <template #buttons>
            <TablerRefreshButton
                :loading='loading'
                @click='refresh'
            />
        </template>
        <template #default>
            <GenericChat
                :chats='chats || []'
                :my-u-i-d='myUID'
                :loading='loading'
                :error='error'
                :can-send='canSend'
                @send='onSend'
                @retry='onRetry'
            />
        </template>
    </MenuTemplate>
</template>

<script setup lang='ts'>
import { ref, computed, onMounted } from 'vue';
import { from } from 'rxjs';
import { liveQuery } from '../../database.ts';
import type { Ref } from 'vue';
import { useObservable } from '@vueuse/rxjs';
import ProfileConfig from '../../base/profile.ts';
import MenuTemplate from '../../components/CloudTAK/util/MenuTemplate.vue';
import GenericChat from '../../components/CloudTAK/util/GenericChat.vue';
import Subscription from '../../base/subscription.ts';
import type { DBSubscriptionChat } from '../../database.ts';
import { TablerRefreshButton } from '@tak-ps/vue-tabler';
import { useMapStore } from '../../stores/map.ts';

const mapStore = useMapStore();

const props = defineProps<{
    subscription: Subscription
}>();

const loading = ref(false);
const error = ref<Error | undefined>(undefined);
const myUID = ref('');
const callsign = ref('');

// TAK Server drops mission chat from senders without MISSION_WRITE
const canSend = computed(() => {
    return props.subscription.subscribed && props.subscription.role.permissions.includes('MISSION_WRITE');
});

const chats: Ref<Array<DBSubscriptionChat> | undefined> = useObservable(
    from(liveQuery(async () => {
        return await props.subscription.chat.list();
    }))
);

onMounted(async () => {
    const username = (await ProfileConfig.get('username'))?.value;
    const tak_callsign = (await ProfileConfig.get('tak_callsign'))?.value;
    myUID.value = username ? `ANDROID-CloudTAK-${username}` : '';
    callsign.value = String(tak_callsign || '');
    await props.subscription.chat.read();
});

async function onSend(message: string): Promise<void> {
    await props.subscription.chat.send(
        message,
        { uid: myUID.value, callsign: callsign.value },
        mapStore.worker
    );
}

async function onRetry(id: string | number): Promise<void> {
    await props.subscription.chat.retry(
        String(id),
        { uid: myUID.value, callsign: callsign.value },
        mapStore.worker
    );
}

async function refresh(): Promise<void> {
    loading.value = true;
    try {
        await props.subscription.feature.refresh();
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        loading.value = false;
    }
}
</script>
