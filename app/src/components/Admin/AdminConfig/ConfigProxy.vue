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
        <div class='py-2 px-2'>
            <TablerLoading v-if='loading' />
            <template v-else>
                <TablerAlert
                    v-if='err'
                    :err='err'
                />

                <div class='d-flex align-items-center gap-3 px-3 py-3 rounded border'>
                    <IconArrowsExchange
                        :size='32'
                        stroke='1'
                        class='flex-shrink-0'
                    />
                    <div class='flex-grow-1 user-select-none'>
                        <div class='fw-bold'>
                            Plugin Proxy
                        </div>
                        <div class='text-secondary small'>
                            {{ config['proxy::enabled']
                                ? 'Plugins can make outbound requests through CloudTAK to the origins below. The image proxy may also reach them when they are private.'
                                : 'Plugins cannot make outbound requests through CloudTAK. The image proxy is limited to public origins.' }}
                        </div>
                    </div>
                    <TablerToggle
                        v-model='config["proxy::enabled"]'
                        :disabled='!edit'
                    />
                </div>

                <div :class='{ "opacity-50": !config["proxy::enabled"] }'>
                    <label class='subheader user-select-none mt-3 mb-2 px-1'>Default Limits</label>

                    <div class='rounded border'>
                        <div class='d-flex align-items-start gap-3 px-3 py-3'>
                            <IconFileDownload
                                :size='32'
                                stroke='1'
                                class='flex-shrink-0'
                            />
                            <div class='flex-grow-1 user-select-none'>
                                <div class='fw-bold'>
                                    Max Response Size
                                </div>
                                <div class='text-secondary small'>
                                    Largest upstream response a plugin may receive, up to 25 MB.
                                </div>
                            </div>
                            <div
                                v-if='!edit'
                                class='fw-bold proxy-inline-label user-select-none'
                            >
                                {{ limits.size }} MB
                            </div>
                            <div
                                v-else
                                class='d-flex align-items-start gap-2'
                            >
                                <div class='proxy-limit'>
                                    <TablerInput
                                        v-model='limits.size'
                                        type='number'
                                        :min='0.001'
                                        :max='25'
                                        :step='0.1'
                                    />
                                </div>
                                <span class='proxy-inline-label proxy-unit user-select-none'>MB</span>
                            </div>
                        </div>
                        <div class='d-flex align-items-start gap-3 px-3 py-3 border-top'>
                            <IconClock
                                :size='32'
                                stroke='1'
                                class='flex-shrink-0'
                            />
                            <div class='flex-grow-1 user-select-none'>
                                <div class='fw-bold'>
                                    Timeout
                                </div>
                                <div class='text-secondary small'>
                                    How long to wait for an upstream response, up to 120 seconds.
                                </div>
                            </div>
                            <div
                                v-if='!edit'
                                class='fw-bold proxy-inline-label user-select-none'
                            >
                                {{ limits.timeout }} sec
                            </div>
                            <div
                                v-else
                                class='d-flex align-items-start gap-2'
                            >
                                <div class='proxy-limit'>
                                    <TablerInput
                                        v-model='limits.timeout'
                                        type='number'
                                        :min='1'
                                        :max='120'
                                    />
                                </div>
                                <span class='proxy-inline-label proxy-unit user-select-none'>sec</span>
                            </div>
                        </div>
                    </div>

                    <div class='d-flex align-items-center justify-content-between mt-3 mb-2 px-1'>
                        <label class='subheader user-select-none'>Allowed Origins</label>

                        <TablerIconButton
                            v-if='edit'
                            title='Add Origin'
                            @click='addWhitelistEntry()'
                        >
                            <IconPlus
                                :size='20'
                                stroke='1'
                            />
                        </TablerIconButton>
                    </div>

                    <div class='rounded border'>
                        <div
                            v-if='!origins.length'
                            class='px-3 py-4 text-center text-secondary small user-select-none'
                        >
                            No origins are allowed, so every plugin request is rejected.
                        </div>

                        <div
                            v-for='(origin, index) in origins'
                            :key='index'
                            class='d-flex align-items-start gap-3 px-3 py-3'
                            :class='{ "border-top": index > 0 }'
                        >
                            <IconWorld
                                :size='32'
                                stroke='1'
                                class='flex-shrink-0'
                            />

                            <div
                                v-if='!edit'
                                class='flex-grow-1 proxy-origin'
                            >
                                <div class='fw-bold font-monospace text-break'>
                                    {{ origin.url }}
                                </div>
                                <div class='text-secondary small user-select-none'>
                                    {{ limitSummary(origin) }}
                                </div>
                            </div>
                            <template v-else>
                                <div class='flex-grow-1 d-flex flex-wrap align-items-start gap-2 proxy-origin'>
                                    <div class='flex-grow-1 proxy-url'>
                                        <TablerInput
                                            v-model='origin.url'
                                            :error='validateOptionalProxyURL(origin.url)'
                                            placeholder='https://api.example.com'
                                        />
                                    </div>
                                    <div class='d-flex align-items-start gap-2'>
                                        <div class='proxy-limit'>
                                            <TablerInput
                                                v-model='origin.size'
                                                type='number'
                                                :min='0.001'
                                                :max='25'
                                                :step='0.1'
                                                :placeholder='String(limits.size)'
                                            />
                                        </div>
                                        <span class='proxy-inline-label proxy-unit user-select-none'>MB</span>
                                        <div class='proxy-limit'>
                                            <TablerInput
                                                v-model='origin.timeout'
                                                type='number'
                                                :min='1'
                                                :max='120'
                                                :placeholder='String(limits.timeout)'
                                            />
                                        </div>
                                        <span class='proxy-inline-label proxy-unit user-select-none'>sec</span>
                                    </div>
                                </div>

                                <div class='d-flex align-items-center flex-shrink-0 proxy-action'>
                                    <TablerIconButton
                                        title='Remove Origin'
                                        @click='removeWhitelistEntry(index)'
                                    >
                                        <IconTrash
                                            :size='20'
                                            color='rgb(var(--tblr-danger-rgb))'
                                            stroke='1'
                                        />
                                    </TablerIconButton>
                                </div>
                            </template>
                        </div>
                    </div>

                    <div
                        v-if='edit && origins.length'
                        class='text-secondary small user-select-none mt-2 px-1'
                    >
                        Origins are scheme and host only. Leave size or timeout blank to use the default limits.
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
    IconArrowsExchange,
    IconFileDownload,
    IconClock,
    IconWorld,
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

function limitSummary(origin: { size: NumberInput; timeout: NumberInput }): string {
    const parts: string[] = [];
    if (origin.size !== '') parts.push(`Up to ${origin.size} MB`);
    if (origin.timeout !== '') parts.push(`${origin.timeout} sec timeout`);
    return parts.length ? parts.join(' \u00b7 ') : 'Default limits';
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

<style scoped>
.proxy-limit {
    width: 5.5rem;
}

.proxy-url {
    min-width: 14rem;
}

.proxy-origin {
    min-width: 0;
}

.proxy-inline-label {
    line-height: 2.25rem;
}

.proxy-action {
    height: 2.25rem;
}

.proxy-unit {
    width: 1.75rem;
}
</style>
