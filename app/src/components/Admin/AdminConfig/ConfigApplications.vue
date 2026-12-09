<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup
            label='Applications'
            description='Shortcuts that point users to external tools and services.'
            :none='config["external::applications"].length ? "" : "No external applications configured."'
        >
            <template
                v-if='edit'
                #actions
            >
                <ConfigAdd
                    title='Add Application'
                    @click='addApplication()'
                />
            </template>

            <ConfigRow
                v-for='(application, index) in config["external::applications"]'
                :key='index'
                :title='edit ? "" : application.name'
                :description='edit ? "" : application.url'
            >
                <template #icon>
                    <img
                        v-if='application.icon'
                        :src='application.icon'
                        alt='Application logo'
                        class='application-logo'
                    >
                    <IconApps
                        v-else
                        :size='32'
                        stroke='1'
                    />
                </template>
                <template
                    v-if='edit'
                    #below
                >
                    <TablerInput
                        v-model='application.name'
                        :error='applicationNameError(application)'
                        label='Application Name'
                        placeholder='Example App'
                    />
                    <TablerInput
                        v-model='application.url'
                        :error='applicationUrlError(application)'
                        label='Application URL'
                        placeholder='https://example.com'
                    />
                    <TablerUploadLogo
                        v-model='application.icon'
                        :input-id='`external-application-logo-${index}`'
                        label='Application Logo'
                    />
                </template>
                <ConfigRemove
                    v-if='edit'
                    title='Remove Application'
                    @click='removeApplication(index)'
                />
            </ConfigRow>
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { server } from '../../../std.ts';
import { validateTextNotEmpty, validateURL } from '../../../utils/validators.ts';
import {
    TablerInput,
    TablerUploadLogo,
} from '@tak-ps/vue-tabler';
import {
    IconApps,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigRow from './util/ConfigRow.vue';
import ConfigAdd from './util/ConfigAdd.vue';
import ConfigRemove from './util/ConfigRemove.vue';

type ExternalApplication = {
    name: string;
    icon: string;
    url: string;
};

type ExternalApplicationsConfig = {
    'external::applications': ExternalApplication[];
};

function createApplication(): ExternalApplication {
    return {
        name: '',
        icon: '',
        url: '',
    };
}

function cloneApplications(applications: unknown): ExternalApplication[] {
    if (!Array.isArray(applications)) return [];

    return applications.map((application) => {
        const value = application as Partial<ExternalApplication> | null;

        return {
            name: typeof value?.name === 'string' ? value.name : '',
            icon: typeof value?.icon === 'string' ? value.icon : '',
            url: typeof value?.url === 'string' ? value.url : '',
        };
    });
}

const loading = ref(false);
const edit = ref(false);
const err = ref<Error | null>(null);

const config = ref<ExternalApplicationsConfig>({
    'external::applications': [],
});

onMounted(() => {
    void fetch();
});

function applicationNameError(application: ExternalApplication): string {
    return validateTextNotEmpty(application.name.trim());
}

function applicationUrlError(application: ExternalApplication): string {
    const url = application.url.trim();
    if (!url) return 'This field cannot be empty';
    return validateURL(url);
}

function isEmptyApplication(application: ExternalApplication): boolean {
    return !application.name.trim() && !application.url.trim() && !application.icon.trim();
}

function addApplication(): void {
    config.value['external::applications'].push(createApplication());
}

function removeApplication(index: number): void {
    config.value['external::applications'].splice(index, 1);
}

async function fetch(): Promise<void> {
    loading.value = true;
    err.value = null;

    try {
        const { data, error } = await server.GET('/api/config', {
            params: {
                query: {
                    keys: 'external::applications'
                }
            }
        });
        if (error) throw new Error(error.message);

        config.value['external::applications'] = cloneApplications(data['external::applications']);
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }

    loading.value = false;
}

async function save(): Promise<void> {
    loading.value = true;
    err.value = null;

    try {
        const applications = cloneApplications(config.value['external::applications'])
            .map((application) => ({
                name: application.name.trim(),
                icon: application.icon,
                url: application.url.trim(),
            }))
            .filter((application) => !isEmptyApplication(application));

        const invalid = applications.find((application) => {
            return Boolean(applicationNameError(application) || applicationUrlError(application));
        });

        if (invalid) {
            throw new Error(`Invalid application entry: ${applicationNameError(invalid) || applicationUrlError(invalid)}`);
        }

        const { error } = await server.PUT('/api/config', {
            body: {
                'external::applications': applications,
            }
        });
        if (error) throw new Error(error.message);

        edit.value = false;
        await fetch();
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save external applications config:', error);
    }

    loading.value = false;
}
</script>

<style scoped>
.application-logo {
    width: 2rem;
    height: 2rem;
    object-fit: contain;
}
</style>
