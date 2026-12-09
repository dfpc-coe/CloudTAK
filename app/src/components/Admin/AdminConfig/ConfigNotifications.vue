<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup>
            <ConfigRow
                :icon='IconBell'
                title='Notifications'
                :description='config["notification::enabled"]
                    ? "CloudTAK delivers notifications through the channels enabled below."
                    : "No notifications are delivered, regardless of the channels below."'
            >
                <TablerToggle
                    v-model='config["notification::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
        </ConfigGroup>

        <ConfigGroup
            label='SMS'
            :dimmed='!config["notification::enabled"]'
        >
            <ConfigRow
                :icon='IconMessage2'
                title='SMS Notifications'
                description='Send notifications as text messages.'
            >
                <TablerToggle
                    v-model='config["notification::sms::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
            <ConfigField
                v-if='config["notification::sms::enabled"]'
                v-model='config["notification::sms::service"]'
                :edit='edit'
                :icon='IconCloud'
                title='SMS Service'
                :options='["aws"]'
                inline
                width='10rem'
            />
        </ConfigGroup>

        <ConfigGroup
            label='Email'
            :dimmed='!config["notification::enabled"]'
        >
            <ConfigRow
                :icon='IconMail'
                title='Email Notifications'
                description='Send notifications by email.'
            >
                <TablerToggle
                    v-model='config["notification::email::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
            <ConfigField
                v-if='config["notification::email::enabled"]'
                v-model='config["notification::email::service"]'
                :edit='edit'
                :icon='IconCloud'
                title='Email Service'
                :options='["aws"]'
                inline
                width='10rem'
            />
        </ConfigGroup>

        <ConfigGroup
            label='Push'
            :dimmed='!config["notification::enabled"]'
        >
            <ConfigRow
                :icon='IconDeviceMobileMessage'
                title='Push Notifications'
                description='Send notifications to mobile devices.'
            >
                <TablerToggle
                    v-model='config["notification::push::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
            <template v-if='config["notification::push::enabled"]'>
                <ConfigField
                    v-model='config["notification::push::service"]'
                    :edit='edit'
                    :icon='IconCloud'
                    title='Push Service'
                    :options='["firebase"]'
                    inline
                    width='10rem'
                />
                <template v-if='config["notification::push::service"] === "firebase"'>
                    <ConfigField
                        v-model='config["notification::push::firebase::project_id"]'
                        :edit='edit'
                        :icon='IconId'
                        title='Firebase Project ID'
                        mono
                    />
                    <ConfigField
                        v-model='config["notification::push::firebase::client_email"]'
                        :edit='edit'
                        :icon='IconAt'
                        title='Firebase Client Email'
                        mono
                    />
                    <ConfigField
                        v-model='config["notification::push::firebase::private_key"]'
                        :edit='edit'
                        :icon='IconKey'
                        title='Firebase Private Key'
                        description='The private_key from the Firebase service account JSON: the full PEM block, including the BEGIN/END lines.'
                        :rows='6'
                        secret
                    />
                </template>
            </template>
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { server } from '../../../std.ts';
import {
    TablerToggle,
} from '@tak-ps/vue-tabler';
import {
    IconBell,
    IconMessage2,
    IconMail,
    IconDeviceMobileMessage,
    IconCloud,
    IconId,
    IconAt,
    IconKey,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigRow from './util/ConfigRow.vue';
import ConfigField from './util/ConfigField.vue';

interface NotificationConfig {
    'notification::enabled': boolean;
    'notification::sms::enabled': boolean;
    'notification::sms::service': 'aws';
    'notification::email::enabled': boolean;
    'notification::email::service': 'aws';
    'notification::push::enabled': boolean;
    'notification::push::service': 'firebase';
    'notification::push::firebase::project_id': string;
    'notification::push::firebase::client_email': string;
    'notification::push::firebase::private_key': string;
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<NotificationConfig>({
    'notification::enabled': false,
    'notification::sms::enabled': false,
    'notification::sms::service': 'aws',
    'notification::email::enabled': false,
    'notification::email::service': 'aws',
    'notification::push::enabled': false,
    'notification::push::service': 'firebase',
    'notification::push::firebase::project_id': '',
    'notification::push::firebase::client_email': '',
    'notification::push::firebase::private_key': '',
});

onMounted(() => {
    void fetch();
});

async function fetch(): Promise<void> {
    loading.value = true;
    err.value = null;

    try {
        const { data, error } = await server.GET('/api/config', {
            params: {
                query: {
                    keys: Object.keys(config.value).join(',')
                }
            }
        });
        if (error) throw new Error(error.message);

        config.value = {
            'notification::enabled': data['notification::enabled'] ?? false,
            'notification::sms::enabled': data['notification::sms::enabled'] ?? false,
            'notification::sms::service': data['notification::sms::service'] ?? 'aws',
            'notification::email::enabled': data['notification::email::enabled'] ?? false,
            'notification::email::service': data['notification::email::service'] ?? 'aws',
            'notification::push::enabled': data['notification::push::enabled'] ?? false,
            'notification::push::service': data['notification::push::service'] ?? 'firebase',
            'notification::push::firebase::project_id': data['notification::push::firebase::project_id'] ?? '',
            'notification::push::firebase::client_email': data['notification::push::firebase::client_email'] ?? '',
            'notification::push::firebase::private_key': data['notification::push::firebase::private_key'] ?? '',
        };
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }

    loading.value = false;
}

async function save(): Promise<void> {
    loading.value = true;
    err.value = null;

    try {
        const { error } = await server.PUT('/api/config', {
            body: config.value,
        });
        if (error) throw new Error(error.message);
        edit.value = false;
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }

    loading.value = false;
}
</script>
