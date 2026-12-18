<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup label='Branding'>
            <ConfigField
                v-model='config["login::name"]'
                :edit='edit'
                :icon='IconTypography'
                title='Login Page Title'
                description='Name shown at the top of the login page.'
                placeholder='CloudTAK'
                empty='CloudTAK'
            />
            <ConfigField
                v-model='config["login::username"]'
                :edit='edit'
                :icon='IconUser'
                title='Username Label'
                description='Label for the username field on the login page ie: Email, Callsign, etc.'
            />
            <ConfigLogo
                v-model='config["login::logo"]'
                :edit='edit'
                title='Login Logo'
                description='PNG or SVG logo shown on the login page.'
                input-id='login-logo'
            />
            <ConfigField
                v-model='config["login::brand::enabled"]'
                :edit='edit'
                :icon='IconBadge'
                title='Large Brand Logo'
                description='Show a large brand logo alongside the login form.'
                :options='["default", "enabled", "disabled"]'
                inline
                width='10rem'
            />
            <ConfigLogo
                v-if='config["login::brand::enabled"] === "enabled"'
                v-model='config["login::brand::logo"]'
                :edit='edit'
                title='Large Brand Logo Image'
                input-id='login-brand-logo'
            />
            <ConfigRow
                :icon='IconPalette'
                title='Custom Background'
                description='Replace the default login page background with a solid colour.'
            >
                <TablerToggle
                    v-model='config["login::background::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
            <ConfigField
                v-if='config["login::background::enabled"]'
                v-model='config["login::background::color"]'
                :edit='edit'
                :icon='IconColorSwatch'
                title='Background Colour'
                type='color'
                inline
                mono
            />
        </ConfigGroup>

        <ConfigGroup label='Links'>
            <ConfigField
                v-model='config["login::signup"]'
                :edit='edit'
                :icon='IconUserPlus'
                title='TAK Server Signup Link'
                description='Where users are sent to request an account.'
                :error='validateURL(config["login::signup"])'
                mono
            />
            <ConfigField
                v-model='config["login::forgot"]'
                :edit='edit'
                :icon='IconLockQuestion'
                title='TAK Server Password Reset Link'
                description='Where users are sent to reset a forgotten password.'
                :error='validateURL(config["login::forgot"])'
                mono
            />
        </ConfigGroup>

        <ConfigGroup label='Single Sign-On'>
            <ConfigRow
                :icon='IconShieldLock'
                title='OIDC SSO'
                description='Let users sign in through an OpenID Connect provider. This feature is in beta and may not be fully functional.'
            >
                <TablerToggle
                    v-model='config["oidc::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
            <template v-if='config["oidc::enabled"]'>
                <ConfigRow
                    :icon='IconLock'
                    title='Enforce SSO'
                    description='Disable username and password login.'
                >
                    <TablerToggle
                        v-model='config["oidc::enforced"]'
                        :disabled='!edit'
                    />
                </ConfigRow>
                <ConfigField
                    v-model='config["oidc::name"]'
                    :edit='edit'
                    :icon='IconTypography'
                    title='Provider Name'
                    placeholder='SSO'
                />
                <ConfigField
                    v-model='config["oidc::discovery"]'
                    :edit='edit'
                    :icon='IconLink'
                    title='OIDC Discovery URL'
                    placeholder='https://...'
                    mono
                />
                <ConfigField
                    v-model='config["oidc::client"]'
                    :edit='edit'
                    :icon='IconId'
                    title='Client ID'
                    mono
                />
                <ConfigField
                    v-model='config["oidc::secret"]'
                    :edit='edit'
                    :icon='IconKey'
                    title='Client Secret'
                    secret
                />
                <ConfigField
                    v-model='config["oidc::redirect"]'
                    :edit='edit'
                    :icon='IconArrowBack'
                    title='Redirect URI'
                    placeholder='/api/auth/callback'
                    mono
                />
                <ConfigField
                    v-model='config["oidc::scopes"]'
                    :edit='edit'
                    :icon='IconListCheck'
                    title='Scopes'
                    placeholder='openid profile email'
                    mono
                />
                <ConfigLogo
                    v-model='config["oidc::logo"]'
                    :edit='edit'
                    title='OIDC Logo'
                    input-id='oidc-logo'
                />
            </template>
        </ConfigGroup>

        <ConfigGroup label='Passkeys'>
            <ConfigRow
                :icon='IconFingerprint'
                title='Passkey Authentication'
                description='Let users register and sign in with passkeys.'
            >
                <TablerToggle
                    v-model='config["passkey::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
        </ConfigGroup>

        <ConfigGroup label='Authentication Code'>
            <ConfigRow
                :icon='IconShieldLock'
                title='Authentication Code Field'
                description='Show an optional field for a one-time code on the login page. When filled in, the code is appended to the password before it is sent to the TAK Server, for LDAP or other backends that read an MFA code from the end of the password (ie: Authentik LDAP outpost with Code-based MFA Support).'
            >
                <TablerToggle
                    v-model='config["login::mfa::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
            <ConfigField
                v-if='config["login::mfa::enabled"]'
                v-model='config["login::mfa::separator"]'
                :edit='edit'
                :icon='IconSeparator'
                title='Code Separator'
                description='Characters placed between the password and the code. Authentik LDAP expects ";". Leave empty for backends such as FreeIPA that read the code directly after the password.'
                inline
                mono
                width='6rem'
            />
        </ConfigGroup>

        <ConfigGroup label='Sessions'>
            <ConfigField
                v-model='config["login::token::expiry"]'
                :edit='edit'
                :icon='IconClock'
                title='Login Token Lifetime'
                description='How long a login token is valid before the client must refresh it. Default 192 hours (8 days).'
                type='number'
                :min='1'
                unit='hours'
                inline
            />
            <ConfigField
                v-model='config["login::refresh::expiry"]'
                :edit='edit'
                :icon='IconHourglass'
                title='Session Inactivity Timeout'
                description='A session expires after this long without a refresh, and each refresh extends it by this much. Default 720 hours (30 days).'
                type='number'
                :min='1'
                unit='hours'
                inline
            />
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { server } from '../../../std.ts';
import { validateURL } from '../../../utils/validators.ts';
import {
    TablerToggle,
} from '@tak-ps/vue-tabler';
import {
    IconTypography,
    IconUser,
    IconBadge,
    IconPalette,
    IconColorSwatch,
    IconUserPlus,
    IconLockQuestion,
    IconShieldLock,
    IconLock,
    IconLink,
    IconId,
    IconKey,
    IconArrowBack,
    IconListCheck,
    IconFingerprint,
    IconClock,
    IconHourglass,
    IconSeparator,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigRow from './util/ConfigRow.vue';
import ConfigField from './util/ConfigField.vue';
import ConfigLogo from './util/ConfigLogo.vue';

interface LoginConfig {
    'login::name': string;
    'login::logo': string;
    'login::forgot': string;
    'login::signup': string;
    'login::username': string;
    'login::brand::enabled': 'default' | 'enabled' | 'disabled';
    'login::brand::logo': string;
    'login::background::enabled': boolean;
    'login::background::color': string;
    'oidc::enabled': boolean;
    'oidc::enforced': boolean;
    'oidc::name': string;
    'oidc::client': string;
    'oidc::secret': string;
    'oidc::discovery': string;
    'oidc::redirect': string;
    'oidc::scopes': string;
    'oidc::logo': string;
    'passkey::enabled': boolean;
    'login::mfa::enabled': boolean;
    'login::mfa::separator': string;
    'login::token::expiry': number;
    'login::refresh::expiry': number;
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<LoginConfig>({
    'login::name': '',
    'login::logo': '',
    'login::forgot': '',
    'login::signup': '',
    'login::username': 'Username or Email',
    'login::brand::enabled': 'default',
    'login::brand::logo': '',
    'login::background::enabled': false,
    'login::background::color': '#000000',
    'oidc::enabled': false,
    'oidc::enforced': false,
    'oidc::name': '',
    'oidc::client': '',
    'oidc::secret': '',
    'oidc::discovery': '',
    'oidc::redirect': '',
    'oidc::scopes': '',
    'oidc::logo': '',
    'passkey::enabled': true,
    'login::mfa::enabled': false,
    'login::mfa::separator': ';',
    'login::token::expiry': 192,
    'login::refresh::expiry': 720,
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
            'login::name': data['login::name'] ?? '',
            'login::logo': data['login::logo'] ?? '',
            'login::forgot': data['login::forgot'] ?? '',
            'login::signup': data['login::signup'] ?? '',
            'login::username': data['login::username'] ?? 'Username or Email',
            'login::brand::enabled': data['login::brand::enabled'] ?? 'default',
            'login::brand::logo': data['login::brand::logo'] ?? '',
            'login::background::enabled': data['login::background::enabled'] ?? false,
            'login::background::color': data['login::background::color'] ?? '#000000',
            'oidc::enabled': data['oidc::enabled'] ?? false,
            'oidc::enforced': data['oidc::enforced'] ?? false,
            'oidc::name': data['oidc::name'] ?? '',
            'oidc::client': data['oidc::client'] ?? '',
            'oidc::secret': data['oidc::secret'] ?? '',
            'oidc::discovery': data['oidc::discovery'] ?? '',
            'oidc::redirect': data['oidc::redirect'] ?? '',
            'oidc::scopes': data['oidc::scopes'] ?? '',
            'oidc::logo': data['oidc::logo'] ?? '',
            'passkey::enabled': data['passkey::enabled'] ?? true,
            'login::mfa::enabled': data['login::mfa::enabled'] ?? false,
            'login::mfa::separator': data['login::mfa::separator'] ?? ';',
            'login::token::expiry': data['login::token::expiry'] ?? 192,
            'login::refresh::expiry': data['login::refresh::expiry'] ?? 720,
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
            body: {
                ...config.value,
                'login::token::expiry': Number(config.value['login::token::expiry']),
                'login::refresh::expiry': Number(config.value['login::refresh::expiry']),
            }
        });
        if (error) throw new Error(error.message);

        edit.value = false;
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save login config:', error);
    }
    loading.value = false;
}
</script>
