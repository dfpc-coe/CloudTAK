<template>
    <div
        class='page page-center cloudtak-gradient position-relative'
        style='overflow: auto;'
    >
        <div
            v-if='customBackgroundColor'
            class='position-absolute w-100 h-100 top-0 start-0 bg-fade-enter'
            style='z-index: 0;'
            :style='{ backgroundColor: customBackgroundColor }'
        />

        <img
            v-if='loginConfig.loaded && footerLogo'
            class='position-absolute d-none d-md-inline user-select-none'
            :class='{ "logo-visible": footerLogoLoaded }'
            draggable='false'
            style='
                height: 48px;
                bottom: 24px;
                left: 24px;
                opacity: 0;
                transition: opacity 0.8s ease-in-out;
                z-index: 1;
            '
            :src='footerLogo'
            alt='CloudTAK Logo'
            @load='footerLogoLoaded = true'
        >

        <div
            class='container container-normal py-4 position-relative'
            style='z-index: 1;'
        >
            <div class='row align-items-center g-4'>
                <div class='col-lg'>
                    <div class='container-tight'>
                        <div class='card card-md cloudtak-panel'>
                            <div class='card-body'>
                                <LoginBox @done='navigateAfterLogin' />
                            </div>
                        </div>
                        <div
                            v-if='loginConfig.login && loginConfig.login.signup'
                            class='text-center text-muted mt-3'
                        >
                            Don't have an account yet?
                            <a
                                tabindex='-1'
                                class='cursor-pointer'
                                :href='loginConfig.login.signup'
                            >Sign Up</a>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div
            class='dropup position-absolute'
            style='bottom: 24px; right: 24px; z-index: 20;'
        >
            <div
                class='cursor-pointer'
                @click='showSettings = !showSettings'
            >
                <IconSettings class='text-secondary' />
            </div>

            <div
                v-if='showSettings'
                class='dropdown-menu dropdown-menu-card show dropdown-menu-end p-0 shadow'
                style='min-width: 300px; bottom: 100% !important; top: auto !important; right: 0 !important; left: auto !important;'
            >
                <div class='card'>
                    <div class='card-header'>
                        <h3 class='card-title'>
                            Login Settings
                        </h3>
                        <div class='card-actions'>
                            <button
                                class='btn-close'
                                @click.stop='showSettings = false'
                            />
                        </div>
                    </div>
                    <div class='card-body p-0'>
                        <div
                            v-if='isBundledPlatform()'
                            class='px-3 pt-2 pb-2 border-bottom'
                        >
                            <button
                                class='btn btn-sm btn-outline-secondary w-100'
                                @click='switchServers'
                            >
                                Switch Servers
                            </button>
                        </div>
                        <div class='px-3 pt-2 pb-1 border-bottom'>
                            <span class='text-muted small'>Running </span>
                            <code class='small'>v{{ version }}</code>
                            <span class='text-muted small'> (build: {{ buildHash }})</span>
                        </div>
                        <div
                            v-if='workers.length === 0'
                            class='p-3 text-muted text-center'
                        >
                            No Service Workers Found
                        </div>
                        <div
                            v-else
                            class='list-group list-group-flush'
                        >
                            <div
                                v-for='w in workers'
                                :key='w.url'
                                class='list-group-item'
                            >
                                <div class='d-flex justify-content-between align-items-center'>
                                    <div
                                        class='text-truncate me-2'
                                        title='Service Worker'
                                    >
                                        <div class='fw-bold'>
                                            {{ w.url }}
                                        </div>
                                        <div class='mt-1 d-flex align-items-center gap-2'>
                                            <TablerBadge
                                                background-color='rgba(34, 197, 94, 0.2)'
                                                border-color='rgba(34, 197, 94, 0.5)'
                                                text-color='#16a34a'
                                            >
                                                {{ w.state }}
                                            </TablerBadge>
                                            <div
                                                v-if='w.version'
                                                class='text-muted small'
                                            >
                                                v{{ w.version }}
                                            </div>
                                            <div
                                                v-if='w.build'
                                                class='text-muted small'
                                            >
                                                {{ w.build }}
                                            </div>
                                        </div>
                                    </div>
                                    <button
                                        class='btn btn-icon btn-ghost-danger btn-sm'
                                        title='Unregister'
                                        @click='unregister(w.registration)'
                                    >
                                        <IconTrash size='16' />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { ref, computed, onMounted, watch } from 'vue';
import { version } from '../../package.json';
import { IconSettings, IconTrash } from '@tabler/icons-vue';
import { Preferences } from '@capacitor/preferences';
import LoginBox from './util/LoginBox.vue';
import { loginConfig, loadLoginConfig } from '../utils/login-config.ts';
import { isBundledPlatform, supportsServiceWorker } from '../utils/capacitor.ts';
import { getCurrentEntryBuildId } from '../utils/service-worker.ts';
import { useRouter, useRoute } from 'vue-router'
import { useAppStore } from '../stores/app.ts';
import { TablerBadge } from '@tak-ps/vue-tabler'

const emit = defineEmits([ 'login' ]);

const route = useRoute();
const router = useRouter();

const appStore = useAppStore();

const footerLogoLoaded = ref(false);

const customBackgroundColor = computed(() => {
    if (loginConfig.login?.background?.enabled && loginConfig.login.background.color) {
        return loginConfig.login.background.color;
    }
    return null;
});

const footerLogo = computed(() => {
    if (!loginConfig.login) return undefined;

    if (loginConfig.login.brand?.enabled === 'disabled') {
        return undefined;
    } else if (loginConfig.login.brand?.logo) {
        return loginConfig.login.brand.logo;
    } else {
        return '/CloudTAKLogoText.svg';
    }
});

const buildHash = getCurrentEntryBuildId();

const showSettings = ref(false);
const workers = ref<{
    url: string;
    state: string;
    version?: string | null;
    build?: string | null;
    registration: ServiceWorkerRegistration
}[]>([]);

const fetchWorkers = async () => {
    if (!supportsServiceWorker()) return;
    const registrations = await navigator.serviceWorker.getRegistrations();
    workers.value = registrations.map(r => {
        const worker = r.active || r.waiting || r.installing;
        const scriptURL = worker?.scriptURL;

        let url = 'Unknown';
        let version: string | null = null;
        let build: string | null = null;

        if (scriptURL) {
            try {
                const u = new URL(scriptURL);
                url = u.origin + u.pathname;
                version = u.searchParams.get('v');
                build = u.searchParams.get('build');
            } catch {
                url = scriptURL;
            }
        }

        return {
            url,
            state: worker?.state || 'Unknown',
            version,
            build,
            registration: r
        }
    });
}

const unregister = async (r: ServiceWorkerRegistration) => {
    await r.unregister();
    await fetchWorkers();
}

async function switchServers(): Promise<void> {
    await appStore.destroySession();
    await Preferences.remove({ key: 'serverUrl' });
    window.location.href = '/setup.html';
}

watch(showSettings, (val) => {
    if (val) fetchWorkers();
});

onMounted(() => {
    void loadLoginConfig();
});

function navigateAfterLogin(redirect?: string) {
    emit('login');

    const target = redirect || route.query.redirect;

    if (target && !String(target).includes('/login')) {
        const redirectPath = String(target);
        const resolved = router.resolve(redirectPath);

        const isSafeRedirect = (() => {
            try {
                const url = new URL(redirectPath, window.location.origin);
                const isSameOrigin = url.origin === window.location.origin;
                const isHttpProtocol = url.protocol === 'http:' || url.protocol === 'https:';
                return isSameOrigin && isHttpProtocol;
            } catch {
                return false;
            }
        })();

        if (resolved.matched.length > 0 && !appStore.reloadRequired) {
            router.replace(redirectPath);
        } else if (isSafeRedirect) {
            window.location.href = redirectPath;
        } else {
            router.replace("/");
        }
    } else if (appStore.reloadRequired) {
        window.location.href = '/';
    } else {
        router.replace("/");
    }
}
</script>

<style scoped>
.logo-visible {
    opacity: 1 !important;
}

.bg-fade-enter {
    animation: fadeIn 0.8s ease-in-out forwards;
}

@keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
}
</style>
