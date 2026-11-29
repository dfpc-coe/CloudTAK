import * as VueRouter from 'vue-router'
import Login from './components/Login.vue'

const router = VueRouter.createRouter({
    history: VueRouter.createWebHistory(),
    routes: [
        {
            path: '/',
            name: 'home',
            component: () => import('./components/CloudTAK/Map.vue'),
            children: [{
                path: 'query/:coords',
                name: 'home-menu-query',
                component: () => import('./components/CloudTAK/QueryView.vue'),
            },{
                path: 'cot/:uid/:tab?',
                name: 'home-menu-cot',
                component: () => import('./components/CloudTAK/CoTView.vue'),
            },{
                path: 'cot/:uid/appearance',
                name: 'home-menu-cot-appearance',
                component: () => import('./components/CloudTAK/CoTAppearance.vue'),
            },{
                path: 'event/:event/:tab?',
                name: 'home-menu-core-entity',
                component: () => import('./components/CloudTAK/CoreEntityView.vue'),
            },{
                path: 'event/:event/appearance',
                name: 'home-menu-core-entity-appearance',
                component: () => import('./components/CloudTAK/CoreEntityAppearance.vue'),
                props: { kind: 'event' },
            },{
                path: 'device/:device/:tab?',
                name: 'home-menu-core-device',
                component: () => import('./components/CloudTAK/CoreDeviceView.vue'),
            },{
                path: 'device/:device/appearance',
                name: 'home-menu-core-device-appearance',
                component: () => import('./components/CloudTAK/CoreEntityAppearance.vue'),
                props: { kind: 'device' },
            },{
                path: 'menu',
                name: 'home-menu',
                children: [{
                    path: '',
                    name: 'home-menu-main',
                    component: () => import('./components/CloudTAK/MainMenuContents.vue')
                }]
            }]
        },

        // Intentionally not a dynamic import to ensure it's included in the build
        // It contains a utility to hard reload the app
        { path: '/login', name: 'login', component: Login },

        { path: '/configure', name: 'configure', component: () => import('./components/Configure.vue') },

        { path: '/:catchAll(.*)', redirect: '/' },
    ]
});

// A navigation away aborts in-flight route chunk imports; recovering from
// those would cancel the navigation and reload this page instead
let unloading = false;
if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => { unloading = true; });
}

router.onError((error, to) => {
    if (unloading) return;

    if (
        error.message.includes('Failed to fetch dynamically imported module') ||
        error.message.includes('Importing a module script failed')
    ) {
        if (!to?.query?.reload) {
            if (navigator.onLine) {
                window.location.href = to.fullPath;
            } else {
                console.error('Offline: Skipping reload for missing module', error);
            }
        }
    }
});

/** Whether a path resolves to a route other than the catch-all */
export function hasPath(router: VueRouter.Router, path: string): boolean {
    const leaf = router.resolve(path).matched.at(-1);
    return !!leaf && !leaf.path.includes('(.*)');
}

export default router;
