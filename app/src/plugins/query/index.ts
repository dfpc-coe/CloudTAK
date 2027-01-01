import { defineAsyncComponent } from 'vue';
import { IconQuestionMark } from '@tabler/icons-vue';
import router from '../../router.ts';
import type { CorePlugin } from '../types.ts';

const QueryElevation = defineAsyncComponent(() => import('./Elevation.vue'));
const QueryWeather = defineAsyncComponent(() => import('./Weather.vue'));
const QuerySun = defineAsyncComponent(() => import('./Sun.vue'));
const QueryMagnetic = defineAsyncComponent(() => import('./Magnetic.vue'));

export default {
    install(api) {
        api.routes.add({
            path: 'query/:coords',
            name: 'home-menu-query',
            component: () => import('./QueryView.vue')
        }, 'home');

        api.feature.actions.add({
            key: 'info',
            order: 300,
            subjects: ['point'],
            radial: true,
            label: 'Info',
            icon: IconQuestionMark,
            onClick: ({ subject }) => router.push(`/query/${encodeURIComponent(subject.coordinates.join(','))}`)
        });

        api.query.add({
            key: 'elevation',
            order: 100,
            component: QueryElevation
        });

        api.query.add({
            key: 'weather',
            order: 200,
            component: QueryWeather
        });

        api.query.add({
            key: 'sun',
            order: 300,
            component: QuerySun
        });

        api.query.add({
            key: 'magnetic',
            order: 400,
            component: QueryMagnetic
        });
    }
} satisfies CorePlugin;
