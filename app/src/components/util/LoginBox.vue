<template>
    <div
        v-if='!loginConfig.loaded'
        class='d-flex align-items-center justify-content-center'
        style='height: 400px;'
    >
        <TablerLoading />
    </div>
    <div v-else>
        <div
            class='text-center'
            style='margin-bottom: 24px;'
        >
            <img
                :src='loginConfig.login && loginConfig.login.logo ? loginConfig.login.logo : "/CloudTAKLogo.svg"'
                :style='{ height: renewing ? "96px" : "150px" }'
                draggable='false'
                class='user-select-none'
                alt='CloudTAK System Logo'
            >
        </div>
        <h2 class='h2 text-center mb-4'>
            {{ renewing ? 'Renew your certificate' : 'Login to your account' }}
        </h2>
        <TablerInlineAlert
            v-if='ssoError && !loading'
            class='mb-3'
            title='SSO Login Failed'
            :description='ssoError'
            severity='danger'
        />
        <TablerLoading
            v-if='loading'
            :desc='redirecting ? "Redirecting to SSO..." : renewing ? "Renewing Certificate" : "Logging in"'
        />
        <template v-else-if='renewing'>
            <TablerInlineAlert
                class='mb-3'
                :title='expired ? "Certificate No Longer Valid" : "Certificate Expiring Soon"'
                :description='renewalPrompt'
                :severity='expired ? "danger" : "warning"'
            />
            <div
                v-if='storedUsername'
                class='mb-3 d-flex align-items-center border rounded px-3 py-2'
            >
                <IconUser
                    :size='20'
                    stroke='1.5'
                    class='me-2 text-muted flex-shrink-0'
                />
                <span class='text-truncate'>{{ storedUsername }}</span>
            </div>
            <template v-if='!ssoRenewal'>
                <TablerInput
                    v-model='body.password'
                    icon='lock'
                    type='password'
                    label='Password'
                    placeholder='Your password'
                    autocomplete='current-password'
                    @keyup.enter='renewCertificate'
                />
                <TablerInlineAlert
                    v-if='renewError'
                    class='mt-3'
                    title='Renewal Failed'
                    :description='renewError'
                    severity='danger'
                />
            </template>
            <div class='form-footer d-flex gap-2'>
                <button
                    v-if='ssoRenewal'
                    type='button'
                    class='btn btn-primary flex-fill'
                    @click='signInWithSSO'
                >
                    Renew with {{ loginConfig.oidc.name || 'SSO' }}
                </button>
                <button
                    v-else
                    type='button'
                    class='btn btn-primary flex-fill'
                    :disabled='!body.password'
                    @click='renewCertificate'
                >
                    Renew Certificate
                </button>
                <button
                    v-if='!expired'
                    type='button'
                    class='btn btn-secondary'
                    @click='skipRenewal'
                >
                    Not Now
                </button>
                <button
                    v-else-if='props.renew'
                    type='button'
                    class='btn btn-secondary'
                    @click='appStore.logout'
                >
                    Sign Out
                </button>
            </div>
        </template>
        <template v-else-if='ssoOnly'>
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
                        {{ loginConfig.login?.username || "Username or Email" }}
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
                    :label='loginConfig.login?.username || "Username or Email"'
                    :placeholder='loginConfig.login?.username || "your@email.com"'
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
                            v-if='loginConfig.login && loginConfig.login.forgot'
                            tabindex='-1'
                            class='cursor-pointer'
                            :href='loginConfig.login.forgot'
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
        <template v-if='loginConfig.oidc.enabled && !renewing && !loading && ssoAvailable'>
            <div
                v-if='!ssoOnly'
                class='my-3 d-flex align-items-center'
            >
                <hr class='flex-grow-1 m-0'>
                <span class='mx-2 text-muted small'>or</span>
                <hr class='flex-grow-1 m-0'>
            </div>
            <TablerInlineAlert
                v-if='!loginConfig.oidc.discovery'
                class='mb-2'
                title='OIDC Misconfigured'
                description='The administrator has not configured OIDC correctly. Please contact your system administrator.'
                severity='warning'
            />
            <button
                v-else
                type='button'
                class='btn btn-secondary w-100 d-flex align-items-center justify-content-center gap-2'
                @click='signInWithSSO'
            >
                <img
                    v-if='loginConfig.oidc.logo'
                    :src='loginConfig.oidc.logo'
                    style='height: 20px; width: 20px; object-fit: contain;'
                    alt=''
                >
                Sign in with {{ loginConfig.oidc.name || 'SSO' }}
            </button>
        </template>
        <template v-if='loginConfig.passkey.enabled && !renewing && !loading && !isBundledPlatform()'>
            <div
                v-if='!ssoOnly'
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
    </div>
</template>

<script setup lang='ts'>
/**
 * Sign in form - rendered by the login page, and with `renew` by the modal that
 * has a signed in user replace their TAK certificate, by password or by signing
 * in to the Identity Provider again
 */
import type { Login_Create, Login_CreateRes } from '../../types.ts'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { IconLock, IconFingerprint, IconUser } from '@tabler/icons-vue';
import { startAuthentication, WebAuthnAbortService } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON, AuthenticationResponseJSON } from '@simplewebauthn/browser';
import { isBundledPlatform, isNativePlatform } from '../../utils/capacitor.ts';
import { loginConfig, loadLoginConfig } from '../../utils/login-config.ts';
import { supportsNativeSSO, startSSO, completeSSO, ssoCallback, onAppSSOCallback } from '../../utils/sso.ts';
import type { SSOCallback } from '../../utils/sso.ts';
import { server } from '../../std.ts';
import { useAppStore } from '../../stores/app.ts';
import { useRoute, useRouter } from 'vue-router';
import {
    TablerLoading,
    TablerInput,
    TablerInlineAlert
} from '@tak-ps/vue-tabler'

const props = defineProps<{
    renew?: boolean;
}>();

const emit = defineEmits<{
    (e: 'done', redirect?: string): void;
}>();

const route = useRoute();
const router = useRouter();

const appStore = useAppStore();

const loading = ref(false);
// Waiting for the Identity Provider's sign in page after Sign in with SSO was clicked
const redirecting = ref(false);
const storedUsername = ref<string | null>(null);
const body = ref<Login_Create>({
    username: '',
    password: ''
});

// A passkey login cannot renew a certificate, so it continues into the renewal form
const passkeyRenewal = ref(false);
const renewError = ref<string | undefined>();

const renewing = computed(() => props.renew || passkeyRenewal.value);
const expired = computed(() => appStore.certificate.expired);

const ssoError = ref<string | null>(null);

// The app signs in through the system browser, which older native builds cannot return from
const nativeSSO = ref(false);
const ssoAvailable = computed(() => !isBundledPlatform() || nativeSSO.value);

const ssoOnly = computed(() => {
    return loginConfig.oidc.enabled && loginConfig.oidc.enforced && route.query.local !== 'true' && ssoAvailable.value;
});

// A user who signed in through the Identity Provider may have no password to renew with
const ssoSession = ref(false);
const ssoRenewal = computed(() => ssoSession.value && loginConfig.oidc.enabled && ssoAvailable.value);

const renewalPrompt = computed(() => {
    const action = ssoRenewal.value ? 'Sign in again' : 'Enter your password';

    return expired.value
        ? `Your TAK certificate has expired or been revoked. ${action} to issue a new one.`
        : `Your TAK certificate is expiring soon. ${action} to renew it.`;
});

let stopAppSSO: (() => void) | undefined;
let passkeyStarted = false;

watch(() => loginConfig.loaded && loginConfig.passkey.enabled, (enabled) => {
    if (!enabled || passkeyStarted || renewing.value || isBundledPlatform()) return;
    passkeyStarted = true;
    void startConditionalPasskey();
}, { immediate: true });

onMounted(async () => {
    window.addEventListener('pageshow', onPageShow);
    void loadLoginConfig();

    ssoSession.value = await appStore.getSSO();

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

    nativeSSO.value = await supportsNativeSSO();

    // The app is returned to by its URL scheme wherever it is, the web app on its login page
    if (nativeSSO.value) {
        stopAppSSO = await onAppSSOCallback((callback) => void finishSSO(callback));
    } else if (!props.renew) {
        const callback = ssoCallback(route.query);

        if (callback) {
            const query = { ...route.query };
            delete query.code;
            delete query.sso_error;
            void router.replace({ query });

            await finishSSO(callback);
        }
    }
});

onUnmounted(() => {
    window.removeEventListener('pageshow', onPageShow);
    stopAppSSO?.();
    if (!props.renew) WebAuthnAbortService.cancelCeremony();
});

async function signInWithSSO(): Promise<void> {
    ssoError.value = null;
    // The browser waits for /api/login/oidc, which can take seconds, with nothing else changing on the page
    loading.value = true;
    redirecting.value = true;

    try {
        // A renewal returns to where the user was, a login to where they were headed
        const redirect = props.renew ? route.fullPath : route.query.redirect;

        await startSSO(typeof redirect === 'string' ? redirect : undefined);

        // The web page is navigated away from, the app stays on screen behind the system browser
        if (isNativePlatform()) stopRedirecting();
    } catch (err) {
        ssoError.value = err instanceof Error ? err.message : String(err);
        stopRedirecting();
    }
}

function stopRedirecting(): void {
    loading.value = false;
    redirecting.value = false;
}

// Going back from the Identity Provider restores this page as it was left, with the spinner on
function onPageShow(event: PageTransitionEvent): void {
    if (event.persisted && redirecting.value) stopRedirecting();
}

async function finishSSO(callback: SSOCallback): Promise<void> {
    if ('error' in callback) {
        ssoError.value = callback.error;
        return;
    }

    ssoError.value = null;
    loading.value = true;

    try {
        const { login, redirect } = await completeSSO(callback.code);

        if (!props.renew) {
            await applySession(login, true);
        } else if (login.email === storedUsername.value) {
            await appStore.adoptSession(login);
        } else {
            throw new Error(`Sign in as ${storedUsername.value} to renew this certificate`);
        }

        emit('done', redirect);
    } catch (err) {
        ssoError.value = err instanceof Error ? err.message : String(err);
    } finally {
        // The login page keeps loading until it is navigated away from
        if (props.renew || ssoError.value) loading.value = false;
    }
}

// Clear the stored session and wipe the local database ("Not Me" button).
async function notMe(): Promise<void> {
    try {
        await appStore.destroySession();
    } catch (err) {
        console.error('Failed to clear existing session', err);
    }

    if (appStore.reloadRequired) {
        window.location.reload();
        return;
    }

    storedUsername.value = null;
    body.value.username = '';
    body.value.password = '';
}

// Persist a successful login, wiping the database first if a different user
// than the one cached locally is authenticating.
async function applySession(login: Login_CreateRes, sso = false): Promise<void> {
    const previous = await appStore.getUsername();

    if (previous && previous !== login.email) {
        await appStore.destroySession();
    }

    await appStore.persistSession({ token: login.token, refresh: login.refresh, username: login.email, session: login.session });
    await appStore.setSSO(sso);
    appStore.setCertificateStatus(login);
    storedUsername.value = login.email;
    ssoSession.value = sso;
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

        await applySession(res.data);

        emit('done');
    } catch (err) {
        loading.value = false;
        throw err;
    }
}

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

        await applySession(res.data);

        if (appStore.certificate.required) {
            body.value.password = '';
            passkeyRenewal.value = true;
            loading.value = false;
            return;
        }

        emit('done');
    } catch (err) {
        loading.value = false;
        throw err;
    }
}

async function renewCertificate() {
    if (!body.value.password || loading.value) return;

    loading.value = true;
    renewError.value = undefined;

    try {
        const res = await server.POST('/api/login/certificate', {
            body: { password: body.value.password }
        });
        if (res.error) throw new Error(res.error.message);

        body.value.password = '';
        appStore.setCertificateStatus(res.data);

        if (res.data.certRenewalRequired) {
            throw new Error('The TAK Server did not accept the new certificate - contact your administrator');
        }

        emit('done');
    } catch (err) {
        renewError.value = err instanceof Error ? err.message : String(err);
    } finally {
        loading.value = false;
    }
}

// Only offered while the certificate is still valid
function skipRenewal() {
    appStore.certificate.dismissed = true;
    emit('done');
}
</script>
