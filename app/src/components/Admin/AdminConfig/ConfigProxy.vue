<template>
    <div>
        <Teleport
            defer
            to='#admin-config-actions'
        >
            <TablerIconButton
                v-if='!edit'
                title='Edit'
                @click.stop='edit = true'
            >
                <IconPencil
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <div
                v-else
                class='d-flex gap-1'
            >
                <TablerIconButton
                    color='rgba(var(--tblr-primary-rgb), 0.14)'
                    title='Save'
                    @click.stop='save'
                >
                    <IconDeviceFloppy
                        :size='32'
                        color='rgb(var(--tblr-primary-rgb))'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerIconButton
                    title='Cancel'
                    @click.stop='edit = false; fetch()'
                >
                    <IconX
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
            </div>
        </Teleport>
        <div class='col-lg-12 py-2 px-2'>
            <TablerLoading v-if='loading' />
            <template v-else>
                <TablerAlert
                    v-if='err'
                    :err='err'
                />

                <div class='row'>
                    <div class='col-lg-12'>
                        <TablerToggle
                            v-model='config["proxy::enabled"]'
                            :disabled='!edit'
                            label='Enable Plugin Proxy'
                        />

                        <template v-if='config["proxy::enabled"]'>
                            <p class='text-secondary mt-2 mb-2'>
                                Allow plugins to make outbound requests through CloudTAK. Configure the whitelist as an array of allowed origin URLs. While enabled, whitelisted origins may also be private for the image proxy, which otherwise allows any public origin.
                            </p>

                            <div class='row g-2 mb-3'>
                                <div class='col-md-6'>
                                    <TablerInput
                                        v-model='limits.size'
                                        type='number'
                                        :min='0.001'
                                        :max='25'
                                        :step='0.1'
                                        label='Max Response Size (MB)'
                                        desc='Largest upstream response a plugin may receive - default 1, maximum 25'
                                        :disabled='!edit'
                                    />
                                </div>
                                <div class='col-md-6'>
                                    <TablerInput
                                        v-model='limits.timeout'
                                        type='number'
                                        :min='1'
                                        :max='120'
                                        label='Timeout (seconds)'
                                        desc='How long to wait for an upstream response - default 15, maximum 120'
                                        :disabled='!edit'
                                    />
                                </div>
                            </div>

                            <div class='d-flex align-items-center justify-content-between mb-2'>
                                <label class='form-label mb-0'>Allowed URLs</label>

                                <TablerIconButton
                                    v-if='edit'
                                    title='Add URL'
                                    @click='addWhitelistEntry()'
                                >
                                    <IconPlus
                                        color='rgb(var(--tblr-primary-rgb))'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                            </div>

                            <template v-if='origins.length'>
                                <p class='text-secondary small mb-2'>
                                    Size and timeout are optional per-URL overrides of the limits above.
                                </p>

                                <div
                                    v-for='(origin, index) in origins'
                                    :key='index'
                                    class='d-flex gap-2 align-items-start mb-2'
                                >
                                    <div class='flex-grow-1'>
                                        <TablerInput
                                            v-model='origin.url'
                                            :disabled='!edit'
                                            :error='validateOptionalProxyURL(origin.url)'
                                            placeholder='https://api.example.com'
                                        />
                                    </div>

                                    <div style='width: 110px;'>
                                        <TablerInput
                                            v-model='origin.size'
                                            type='number'
                                            :min='0.001'
                                            :max='25'
                                            :step='0.1'
                                            :disabled='!edit'
                                            placeholder='MB'
                                        />
                                    </div>

                                    <div style='width: 110px;'>
                                        <TablerInput
                                            v-model='origin.timeout'
                                            type='number'
                                            :min='1'
                                            :max='120'
                                            :disabled='!edit'
                                            placeholder='Seconds'
                                        />
                                    </div>

                                    <TablerIconButton
                                        v-if='edit'
                                        title='Remove URL'
                                        @click='removeWhitelistEntry(index)'
                                    >
                                        <IconTrash
                                            color='rgb(var(--tblr-danger-rgb))'
                                            stroke='1'
                                        />
                                    </TablerIconButton>
                                </div>
                            </template>

                            <TablerNone
                                v-else
                                label='No proxy URLs configured'
                                :create='false'
                            />
                        </template>
                    </div>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { server } from '../../../std.ts';
import {
    TablerLoading,
    TablerNone,
    TablerInput,
    TablerToggle,
    TablerIconButton,
    TablerAlert
} from '@tak-ps/vue-tabler';
import {
    IconPencil,
    IconDeviceFloppy,
    IconPlus,
    IconTrash,
    IconX,
} from '@tabler/icons-vue';

type ProxyConfig = {
    'proxy::enabled': boolean;
    'proxy::whitelist': string[];
    'proxy::max_response_bytes': number;
    'proxy::timeout_ms': number;
    'proxy::overrides': Array<{
        origin: string;
        max_response_bytes?: number;
        timeout_ms?: number;
    }>;
}

type NumberInput = number | string;

const MB = 1024 * 1024;

const loading = ref(false);
const edit = ref(false);
const err = ref<Error | null>(null);

const config = ref<ProxyConfig>({
    'proxy::enabled': false,
    'proxy::whitelist': [],
    'proxy::max_response_bytes': MB,
    'proxy::timeout_ms': 15000,
    'proxy::overrides': [],
});

const limits = ref<{ size: NumberInput; timeout: NumberInput }>({ size: 1, timeout: 15 });
const origins = ref<Array<{ url: string; size: NumberInput; timeout: NumberInput }>>([]);

onMounted(() => {
    fetch();
});

function validateProxyURL(value: string): string {
    if (!value.trim()) return 'URL cannot be empty';

    let parsed: URL;
    try {
        parsed = new URL(value.trim());
    } catch (err) {
        return err instanceof Error ? err.message : String(err);
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
        return 'URL must start with http:// or https://';
    }

    if (parsed.username || parsed.password) {
        return 'URLs cannot include credentials';
    }

    if (parsed.pathname && parsed.pathname !== '/') {
        return 'Whitelist URLs must be origin-only';
    }

    if (parsed.search) return 'Whitelist URLs cannot include query parameters';
    if (parsed.hash) return 'URLs cannot include fragments';

    return '';
}

function validateOptionalProxyURL(value: string): string {
    if (!value.trim()) return '';
    return validateProxyURL(value);
}

function normalizeOrigin(value: string): string {
    try {
        return new URL(value.trim()).origin;
    } catch {
        return value.trim();
    }
}

function fromBytes(bytes?: number): NumberInput {
    return bytes === undefined ? '' : Number((bytes / MB).toFixed(3));
}

function fromMs(ms?: number): NumberInput {
    return ms === undefined ? '' : ms / 1000;
}

function toBytes(size: NumberInput): number | undefined {
    return size === '' || isNaN(Number(size)) ? undefined : Math.round(Number(size) * MB);
}

function toMs(timeout: NumberInput): number | undefined {
    return timeout === '' || isNaN(Number(timeout)) ? undefined : Math.round(Number(timeout) * 1000);
}

function addWhitelistEntry(): void {
    origins.value.push({ url: '', size: '', timeout: '' });
}

function removeWhitelistEntry(index: number): void {
    origins.value.splice(index, 1);
}

async function fetch() {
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

        config.value['proxy::enabled'] = Boolean(data['proxy::enabled']);
        config.value['proxy::whitelist'] = Array.isArray(data['proxy::whitelist'])
            ? data['proxy::whitelist'].map((entry) => String(entry))
            : [];
        config.value['proxy::max_response_bytes'] = data['proxy::max_response_bytes'] ?? MB;
        config.value['proxy::timeout_ms'] = data['proxy::timeout_ms'] ?? 15000;
        config.value['proxy::overrides'] = data['proxy::overrides'] ?? [];

        limits.value = {
            size: fromBytes(config.value['proxy::max_response_bytes']),
            timeout: fromMs(config.value['proxy::timeout_ms']),
        };

        origins.value = config.value['proxy::whitelist'].map((url) => {
            const override = config.value['proxy::overrides'].find((entry) => {
                return normalizeOrigin(entry.origin) === normalizeOrigin(url);
            });

            return {
                url,
                size: fromBytes(override?.max_response_bytes),
                timeout: fromMs(override?.timeout_ms),
            };
        });
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }

    loading.value = false;
}

async function save() {
    loading.value = true;
    err.value = null;

    try {
        const entries = origins.value
            .map((entry) => ({ ...entry, url: entry.url.trim() }))
            .filter((entry) => entry.url);

        const overrides: ProxyConfig['proxy::overrides'] = [];
        for (const entry of entries) {
            const max_response_bytes = toBytes(entry.size);
            const timeout_ms = toMs(entry.timeout);
            if (max_response_bytes === undefined && timeout_ms === undefined) continue;

            overrides.push({
                origin: entry.url,
                ...(max_response_bytes !== undefined ? { max_response_bytes } : {}),
                ...(timeout_ms !== undefined ? { timeout_ms } : {}),
            });
        }

        const { error } = await server.PUT('/api/config', {
            body: {
                'proxy::enabled': config.value['proxy::enabled'],
                'proxy::whitelist': entries.map((entry) => entry.url),
                'proxy::max_response_bytes': toBytes(limits.value.size) ?? MB,
                'proxy::timeout_ms': toMs(limits.value.timeout) ?? 15000,
                'proxy::overrides': overrides,
            }
        });
        if (error) throw new Error(error.message);

        edit.value = false;
        await fetch();
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save proxy config:', error);
    }

    loading.value = false;
}
</script>
