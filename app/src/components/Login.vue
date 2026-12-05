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
            v-if='brandStore.loaded && footerLogo'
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
                        <div class='card card-md'>
                            <div
                                v-if='!brandStore || !brandStore.loaded'
                                class='card-body d-flex align-items-center justify-content-center'
                                style='height: 400px;'
                            >
                                <TablerLoading />
                            </div>
                            <div
                                v-else
                                class='card-body'
                            >
                                <div
                                    class='text-center'
                                    style='margin-bottom: 24px;'
                                >
                                    <img
                                        :src='brandStore.login && brandStore.login.logo ? brandStore.login.logo : "/CloudTAKLogo.svg"'
                                        style='height: 150px;'
                                        draggable='false'
                                        class='user-select-none'
                                        alt='CloudTAK System Logo'
                                    >
                                </div>
                                <h2 class='h2 text-center mb-4'>
                                    Login to your account
                                </h2>
                                <TablerLoading
                                    v-if='loading'
                                    desc='Logging in'
                                />
                                <template v-else>
                                    <TablerInlineAlert
                                        v-if='ssoError'
                                        class='mb-3'
                                        title='SSO Login Failed'
                                        :description='ssoError'
                                        severity='danger'
                                    />
                                    <template v-if='brandStore.oidc.enabled && brandStore.oidc.enforced'>
                                        <div class='text-center text-muted py-3'>
                                            <div class='mb-2'>
                                                <IconLock
                                                    :size='32'
                                                    stroke='1.5'
                                                />
                                            </div>
                                            <p class='mb-0'>
                                                This instance only supports Single Sign-On (SSO). Please use the SSO login button below.
                                            </p>
                                        </div>
                                    </template>
                                    <template v-else>
                                        <div class='mb-3'>
                                            <template v-if='storedUsername'>
                                                <label class='form-label'>
                                                    {{ brandStore.login?.username || "Username or Email" }}
                                                </label>
                                                <div class='d-flex align-items-center justify-content-between border rounded px-3 py-2'>
                                                    <div class='d-flex align-items-center text-truncate'>
                                                        <IconUser
                                                            :size='20'
                                                            stroke='1.5'
                                                            class='me-2 text-muted flex-shrink-0'
                                                        />
                                                        <span class='text-truncate'>{{ storedUsername }}</span>
                                                    </div>
                                                    <button
                                                        type='button'
                                                        class='btn btn-sm btn-link text-decoration-none flex-shrink-0 ms-2'
                                                        @click='notMe'
                                                    >
                                                        Not Me
                                                    </button>
                                                </div>
                                            </template>
                                            <TablerInput
                                                v-else
                                                v-model='body.username'
                                                icon='user'
                                                :label='brandStore.login?.username || "Username or Email"'
                                                :placeholder='brandStore.login?.username || "your@email.com"'
                                                autocomplete='username webauthn'
                                                @keyup.enter='createLogin'
                                            />
                                        </div>
                                        <div class='mb-2'>
                                            <div class='d-flex'>
                                                <label class='form-label mb-0'>
                                                    Password
                                                </label>
                                                <span class='ms-auto'>
                                                    <a
                                                        v-if='brandStore.login && brandStore.login.forgot'
                                                        tabindex='-1'
                                                        class='cursor-pointer'
                                                        :href='brandStore.login.forgot'
                                                    >Forgot Password</a>
                                                </span>
                                            </div>
                                            <TablerInput
                                                v-model='body.password'
                                                icon='lock'
                                                type='password'
                                                placeholder='Your password'
                                                @keyup.enter='createLogin'
                                            />
                                        </div>
                                        <div class='form-footer'>
                                            <button
                                                type='submit'
                                                class='btn btn-primary w-100'
                                                @click='createLogin'
                                            >
                                                Sign In
                                            </button>
                                        </div>
                                    </template>
                                    <template v-if='brandStore.oidc.enabled'>
                                        <div
                                            v-if='!brandStore.oidc.enforced'
                                            class='my-3 d-flex align-items-center'
                                        >
                                            <hr class='flex-grow-1 m-0'>
                                            <span class='mx-2 text-muted small'>or</span>
                                            <hr class='flex-grow-1 m-0'>
                                        </div>
                                        <TablerInlineAlert
                                            v-if='!brandStore.oidc.discovery'
                                            class='mb-2'
                                            title='OIDC Misconfigured'
                                            description='The administrator has not configured OIDC correctly. Please contact your system administrator.'
                                            severity='warning'
                                        />
                                        <a
                                            v-else
                                            class='btn btn-secondary w-100 d-flex align-items-center justify-content-center gap-2'
                                            href='/api/login/oidc'
                                        >
                                            <img
                                                v-if='brandStore.oidc.logo'
                                                :src='brandStore.oidc.logo'
                                                style='height: 20px; width: 20px; object-fit: contain;'
                                                alt=''
                                            >
                                            Sign in with {{ brandStore.oidc.name || 'SSO' }}
                                        </a>
                                    </template>
                                    <template v-if='brandStore.passkey.enabled && !loading && !isBundledPlatform()'>
                                        <div
                                            v-if='!brandStore.oidc.enabled || !brandStore.oidc.enforced'
                                            class='my-3 d-flex align-items-center'
                                        >
                                            <hr class='flex-grow-1 m-0'>
                                            <span class='mx-2 text-muted small'>or</span>
                                            <hr class='flex-grow-1 m-0'>
                                        </div>
                                        <button
                                            type='button'
                                            class='btn btn-secondary w-100 d-flex align-items-center justify-content-center gap-2'
                                            @click='authenticatePasskey'
                                        >
                                            <IconFingerprint
                                                :size='20'
                                                stroke='1.5'
                                            />
                                            Sign in with Passkey
                                        </button>
                                    </template>
                                    <template v-if='certRenewal.required && !loading'>
                                        <TablerInlineAlert
                                            class='mt-3 mb-2'
                                            title='Certificate Renewal Required'
                                            :description='certRenewal.expired
                                                ? "Your TAK certificate is expired or no longer valid. Please enter your password to issue a new one."
                                                : "Your TAK certificate is expiring soon. Please enter your password to renew it."'
                                            :severity='certRenewal.expired ? "danger" : "warning"'
                                        />
                                        <div class='mb-3'>
                                            <TablerInput
                                                v-model='certRenewal.password'
                                                icon='lock'
                                                type='password'
                                                label='Password'
                                                placeholder='Enter your password'
                                                @keyup.enter='renewCertificate'
                                            />
                                        </div>
                                        <div class='d-flex gap-2'>
                                            <button
                                                type='button'
                                                class='btn btn-primary flex-fill'
                                                @click='renewCertificate'
                                            >
                                                Renew Certificate
                                            </button>
                                            <button
                                                v-if='!certRenewal.expired'
                                                type='button'
                                                class='btn btn-secondary'
                                                @click='skipCertRenewal'
                                            >
                                                Skip
                                            </button>
                                        </div>
                                    </template>
                                </template>
                            </div>
                        </div>
                        <div
                            v-if='brandStore.login && brandStore.login.signup'
                            class='text-center text-muted mt-3'
                        >
                            Don't have an account yet?
                            <a
                                tabindex='-1'
                                class='cursor-pointer'
                                :href='brandStore.login.signup'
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
import type { Login_Create, ConfigLogin } from '../types.ts'
import { ref, computed, onMounted, onUnmounted, reactive, watch } from 'vue';
import { version } from '../../package.json';
import { IconSettings, IconTrash, IconLock, IconFingerprint, IconUser } from '@tabler/icons-vue';
import { Preferences } from '@capacitor/preferences';
import { startAuthentication, WebAuthnAbortService } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON, AuthenticationResponseJSON } from '@simplewebauthn/browser';
import Config from '../base/config.ts';
import type { FullConfig } from '../base/config.ts';
import { isBundledPlatform, supportsServiceWorker } from '../utils/capacitor.ts';
import { getCurrentEntryBuildId } from '../utils/service-worker.ts';
import { useRouter, useRoute } from 'vue-router'
import { server } from '../std.ts';
import { useAppStore } from '../stores/app.ts';
import {
    TablerBadge,
    TablerLoading,
    TablerInput,
    TablerInlineAlert
} from '@tak-ps/vue-tabler'

const emit = defineEmits([ 'login' ]);

const route = useRoute();
const router = useRouter();

const appStore = useAppStore();

const brandStore = reactive<{
    loaded: boolean;
    login: ConfigLogin | undefined;
    passkey: {
        enabled: boolean;
    };
    oidc: {
        enforced: boolean;
        enabled: boolean;
        discovery: string;
        name: string;
        logo: string;
    };
}>({
    loaded: false,
    login: undefined,
    passkey: {
        enabled: true,
    },
    oidc: {
        enforced: false,
        enabled: false,
        discovery: '',
        name: '',
        logo: ''
    }
});

const footerLogoLoaded = ref(false);

const customBackgroundColor = computed(() => {
    if (brandStore.login?.background?.enabled && brandStore.login.background.color) {
        return brandStore.login.background.color;
    }
    return null;
});

const footerLogo = computed(() => {
    if (!brandStore.login) return undefined;

    if (brandStore.login.brand?.enabled === 'disabled') {
        return undefined;
    } else if (brandStore.login.brand?.logo) {
        return brandStore.login.brand.logo;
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

const loading = ref(false);
const ssoError = ref<string | null>(null);
const storedUsername = ref<string | null>(null);
const body = ref<Login_Create>({
    username: '',
    password: ''
});
const certRenewal = reactive<{
    required: boolean;
    expired: boolean;
    email: string;
    password: string;
}>({
    required: false,
    expired: false,
    email: '',
    password: '',
});

const configKeys: (keyof FullConfig)[] = [
    'login::name',
    'login::logo',
    'login::signup',
    'login::forgot',
    'login::username',
    'login::brand::enabled',
    'login::brand::logo',
    'login::background::enabled',
    'login::background::color',
    'oidc::enforced',
    'oidc::enabled',
    'oidc::discovery',
    'oidc::name',
    'oidc::logo',
    'passkey::enabled' as keyof FullConfig,
];

let passkeyStarted = false;

function applyConfig(config: Partial<FullConfig>): void {
    brandStore.login = {
        name: config['login::name'],
        logo: config['login::logo'],
        signup: config['login::signup'],
        forgot: config['login::forgot'],
        username: config['login::username'] || 'Username or Email',
        brand: {
            enabled: config['login::brand::enabled'] as "default" | "enabled" | "disabled" || 'default',
            logo: config['login::brand::logo']
        },
        background: {
            enabled: config['login::background::enabled'] === true,
            color: config['login::background::color']
        }
    };
    brandStore.oidc.enforced = config['oidc::enforced'] === true;
    brandStore.oidc.enabled = config['oidc::enabled'] === true;
    brandStore.oidc.discovery = config['oidc::discovery'] as string || '';
    brandStore.oidc.name = config['oidc::name'] as string || '';
    brandStore.oidc.logo = config['oidc::logo'] as string || '';
    brandStore.passkey.enabled = (config as Record<string, unknown>)['passkey::enabled'] !== false;
    brandStore.loaded = true;

    if (brandStore.passkey.enabled && !isBundledPlatform() && !passkeyStarted) {
        passkeyStarted = true;
        startConditionalPasskey();
    }
}

onMounted(async () => {
    // Backend redirects failed SSO here with ?sso_error= (see /api/login/oidc*)
    if (typeof route.query.sso_error === 'string' && route.query.sso_error) {
        ssoError.value = route.query.sso_error;
        const nextQuery = { ...route.query };
        delete nextQuery.sso_error;
        router.replace({ query: nextQuery });
    }

    // Successful SSO hands session via URL fragment so tokens never hit access logs
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#sso=')) {
        loading.value = true;
        const payloadRaw = window.location.hash.slice('#sso='.length);
        history.replaceState(null, '', window.location.pathname + window.location.search);
        try {
            const padded = payloadRaw + '='.repeat((4 - (payloadRaw.length % 4)) % 4);
            const payload = JSON.parse(atob(padded.replace(/-/g, '+').replace(/_/g, '/'))) as {
                token: string;
                refresh: string;
                email: string;
                session: string;
                redirect?: string;
                certRenewalRequired?: boolean;
                certExpired?: boolean;
            };
            await applySession({
                token: payload.token,
                refresh: payload.refresh,
                email: payload.email,
                session: payload.session,
            });
            if (payload.certRenewalRequired) {
                certRenewal.required = true;
                certRenewal.expired = Boolean(payload.certExpired);
                certRenewal.email = payload.email;
                certRenewal.password = '';
                loading.value = false;
            } else if (payload.redirect && !payload.redirect.includes('/login')) {
                emit('login');
                router.replace(payload.redirect);
                return;
            } else {
                navigateAfterLogin();
                return;
            }
        } catch (err) {
            console.error('Failed to consume SSO login payload', err);
            ssoError.value = 'SSO Login Failed';
            loading.value = false;
        }
    }

    let config: Partial<FullConfig> = {};
    try {
        config = await Config.list(configKeys);
    } catch (err) {
        console.error('Failed to load login config, using defaults', err);
    }

    applyConfig(config);

    // Cached values may be stale - pick up server-side changes in the background
    Config.refresh(configKeys)
        .then((fresh) => applyConfig({ ...config, ...fresh }))
        .catch((err) => console.warn('Failed to refresh login config', err));

    // The database is intentionally kept until an explicit sign-out or a
    // different user logs in, avoiding a costly resync on token expiry.
    try {
        const existing = await appStore.getUsername();
        if (existing) {
            storedUsername.value = existing;
            body.value.username = existing;
        }
    } catch (err) {
        console.error('Failed to read existing session', err);
    }
});

// Clear the stored session and wipe the local database ("Not Me" button).
async function notMe(): Promise<void> {
    try {
        await appStore.destroySession();
    } catch (err) {
        console.error('Failed to clear existing session', err);
    }

    storedUsername.value = null;
    body.value.username = '';
    body.value.password = '';
}

// Persist a successful login, wiping the database first if a different user
// than the one cached locally is authenticating.
async function applySession(login: { token: string; refresh: string; email: string; session: string }): Promise<void> {
    if (storedUsername.value && storedUsername.value !== login.email) {
        await appStore.destroySession();
    }

    await appStore.persistSession({ token: login.token, refresh: login.refresh, username: login.email, session: login.session });
    storedUsername.value = login.email;
}

async function createLogin() {
    loading.value = true;

    try {
        const res = await server.POST('/api/login', {
            body: {
                username: body.value.username,
                password: body.value.password
             }
        });
        if (res.error) throw new Error(res.error.message);
        const login = res.data;

        await applySession({ token: login.token, refresh: login.refresh, email: login.email, session: login.session });

        navigateAfterLogin();
    } catch (err) {
        loading.value = false;
        throw err;
    }
}

onUnmounted(() => {
    WebAuthnAbortService.cancelCeremony();
});

async function startConditionalPasskey() {
    try {
        if (!window.PublicKeyCredential
            || !PublicKeyCredential.isConditionalMediationAvailable
            || !(await PublicKeyCredential.isConditionalMediationAvailable())
        ) return;

        const optionsRes = await server.POST('/api/login/passkey/authenticate/options', {
            body: {}
        });
        if (optionsRes.error) throw new Error(optionsRes.error.message);

        const credential = await startAuthentication({
            optionsJSON: optionsRes.data as unknown as PublicKeyCredentialRequestOptionsJSON,
            useBrowserAutofill: true,
        });

        await completePasskeyLogin(credential);
    } catch {
        // Conditional mediation was cancelled or unavailable
    }
}

async function authenticatePasskey() {
    loading.value = true;

    try {
        const optionsRes = await server.POST('/api/login/passkey/authenticate/options', {
            body: {}
        });
        if (optionsRes.error) throw new Error(optionsRes.error.message);

        const credential = await startAuthentication({ optionsJSON: optionsRes.data as unknown as PublicKeyCredentialRequestOptionsJSON });

        await completePasskeyLogin(credential);
    } catch (err) {
        loading.value = false;
        throw err;
    }
}

async function completePasskeyLogin(credential: AuthenticationResponseJSON) {
    loading.value = true;

    try {
        const res = await server.POST('/api/login/passkey/authenticate', {
            body: {
                credential: {
                    id: credential.id,
                    rawId: credential.rawId,
                    response: {
                        clientDataJSON: credential.response.clientDataJSON,
                        authenticatorData: credential.response.authenticatorData,
                        signature: credential.response.signature,
                        userHandle: credential.response.userHandle,
                    },
                    authenticatorAttachment: credential.authenticatorAttachment,
                    clientExtensionResults: credential.clientExtensionResults as Record<string, unknown>,
                    type: credential.type,
                }
            }
        });
        if (res.error) throw new Error(res.error.message);
        const login = res.data;

        await applySession({ token: login.token, refresh: login.refresh, email: login.email, session: login.session });

        if (login.certRenewalRequired) {
            certRenewal.required = true;
            certRenewal.expired = Boolean(login.certExpired);
            certRenewal.email = login.email;
            certRenewal.password = '';
            loading.value = false;
            return;
        }

        navigateAfterLogin();
    } catch (err) {
        loading.value = false;
        throw err;
    }
}

function navigateAfterLogin() {
    emit('login');

    if (route.query.redirect && !String(route.query.redirect).includes('/login')) {
        const redirectPath = String(route.query.redirect);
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

        if (resolved.matched.length > 0) {
            router.replace(redirectPath);
        } else if (isSafeRedirect) {
            window.location.href = redirectPath;
        } else {
            router.replace("/");
        }
    } else {
        router.replace("/");
    }
}

async function renewCertificate() {
    loading.value = true;

    try {
        const res = await server.POST('/api/login', {
            body: {
                username: certRenewal.email,
                password: certRenewal.password,
            }
        });
        if (res.error) throw new Error(res.error.message);
        const login = res.data;

        await applySession({ token: login.token, refresh: login.refresh, email: login.email, session: login.session });
        certRenewal.required = false;
        certRenewal.expired = false;
        certRenewal.password = '';

        navigateAfterLogin();
    } catch (err) {
        loading.value = false;
        throw err;
    }
}

function skipCertRenewal() {
    // Only offered while the certificate is still valid (expiring soon, not expired)
    certRenewal.required = false;
    certRenewal.expired = false;
    certRenewal.password = '';
    navigateAfterLogin();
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
