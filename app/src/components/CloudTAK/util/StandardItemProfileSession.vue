<template>
    <StandardItem>
        <div class='d-flex align-items-center gap-3 px-3 py-2'>
            <StatusDot :status='session.active ? "Success" : "Unknown"' />
            <div class='flex-grow-1 overflow-hidden'>
                <div class='d-flex align-items-center gap-2 fw-bold'>
                    <component
                        :is='clientIcon'
                        :size='18'
                        stroke='1.5'
                        class='flex-shrink-0'
                        data-test='session-client-icon'
                    />
                    <span
                        class='text-truncate'
                        data-test='session-client'
                    >{{ client.label }}</span>
                </div>
                <div
                    v-if='client.detail'
                    class='text-muted small text-truncate'
                    data-test='session-detail'
                >
                    {{ client.detail }}
                </div>
                <div class='text-muted small text-truncate'>
                    <span
                        :title='createdFull'
                        data-test='session-created'
                    >{{ created }}</span>
                    <template v-if='address'>
                        &middot; {{ address }}
                    </template>
                </div>
            </div>
            <TablerIconButton
                title='Terminate Session'
                class='flex-shrink-0'
                @click.stop='emit("terminate", session.id)'
            >
                <IconTrash
                    :size='18'
                    stroke='1.5'
                />
            </TablerIconButton>
        </div>
    </StandardItem>
</template>
<script setup lang='ts'>
import { computed } from 'vue';
import StandardItem from './StandardItem.vue';
import StatusDot from '../../util/StatusDot.vue';
import { TablerIconButton } from '@tak-ps/vue-tabler';
import {
    IconBrandAndroid,
    IconBrandApple,
    IconBrowser,
    IconTerminal2,
    IconTrash,
} from '@tabler/icons-vue';
import { sessionAddress, sessionClient } from '../../../utils/session-client.ts';
import type { SessionClientKind } from '../../../utils/session-client.ts';
const emit = defineEmits<{
    terminate: [id: string];
}>();
const props = defineProps<{
    session: {
        id: string;
        username: string;
        created: string;
        ip: string;
        device_type: string;
        browser: string;
        os: string;
        user_agent: string;
        active: boolean;
    };
}>();
const ICONS: Record<SessionClientKind, typeof IconBrowser> = {
    'android-app': IconBrandAndroid,
    'ios-app': IconBrandApple,
    'browser': IconBrowser,
    'script': IconTerminal2,
};
const client = computed(() => sessionClient(props.session));
const clientIcon = computed(() => ICONS[client.value.kind]);
const address = computed(() => sessionAddress(props.session.ip));
// Short enough to leave room for the address on a phone, the full date is the tooltip
const created = computed(() => {
    const date = new Date(props.session.created);
    return date.toLocaleString(undefined, {
        year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
});
const createdFull = computed(() => new Date(props.session.created).toLocaleString());
</script>
