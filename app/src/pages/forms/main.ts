import { createApp } from 'vue'
import * as VueRouter from 'vue-router'
import { createPinia } from 'pinia'
import { initServiceWorker } from '../../utils/service-worker.ts';
import { initGlobalErrorReporting, vueErrorHandler } from '../../lib/reporting/index.ts';

import App from '../../App.vue'

initServiceWorker();
initGlobalErrorReporting();

const router = VueRouter.createRouter({
    history: VueRouter.createWebHistory(),
    routes: [
        {
            path: '/forms',
            name: 'forms',
            component: () => import('../../components/Forms.vue'),
        },
        {
            path: '/forms/new',
            name: 'forms-new',
            component: () => import('../../components/Forms.vue'),
        },
        {
            path: '/forms/:formid/responses',
            name: 'forms-responses',
            component: () => import('../../components/Forms.vue'),
        },
        {
            path: '/forms/:formid/responses/:responseid',
            name: 'forms-response',
            component: () => import('../../components/Forms.vue'),
        },
        {
            path: '/forms/:formid/edit',
            name: 'forms-edit',
            component: () => import('../../components/Forms.vue'),
        },
        {
            path: '/forms/:pathMatch(.*)*',
            redirect: { name: 'forms' },
        }
    ]
});

const app = createApp(App);
const pinia = createPinia()
app.config.errorHandler = vueErrorHandler;
app.use(router);
app.use(pinia);
app.mount('#app');
