import { reactive } from 'vue';
import Config from '../base/config.ts';
import type { FullConfig } from '../base/config.ts';
import type { ConfigLogin } from '../types.ts';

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

export interface LoginConfig {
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
}

/** Branding & sign in options, shared by the login page and the LoginBox within it */
export const loginConfig = reactive<LoginConfig>({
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

let inflight: Promise<void> | undefined;

function applyConfig(config: Partial<FullConfig>): void {
    loginConfig.login = {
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
    loginConfig.oidc.enforced = config['oidc::enforced'] === true;
    loginConfig.oidc.enabled = config['oidc::enabled'] === true;
    loginConfig.oidc.discovery = config['oidc::discovery'] as string || '';
    loginConfig.oidc.name = config['oidc::name'] as string || '';
    loginConfig.oidc.logo = config['oidc::logo'] as string || '';
    loginConfig.passkey.enabled = (config as Record<string, unknown>)['passkey::enabled'] !== false;
    loginConfig.loaded = true;
}

/** Resolves once cached values are applied - server-side changes follow in the background */
export async function loadLoginConfig(): Promise<void> {
    inflight ??= (async () => {
        let config: Partial<FullConfig> = {};
        try {
            config = await Config.list(configKeys);
        } catch (err) {
            console.error('Failed to load login config, using defaults', err);
        }

        applyConfig(config);

        Config.refresh(configKeys)
            .then((fresh) => applyConfig({ ...config, ...fresh }))
            .catch((err) => console.warn('Failed to refresh login config', err));
    })().finally(() => {
        inflight = undefined;
    });

    return await inflight;
}
