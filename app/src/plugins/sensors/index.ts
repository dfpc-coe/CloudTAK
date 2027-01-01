import { defineAsyncComponent } from 'vue';
import { IconCone } from '@tabler/icons-vue';
import type { CorePlugin } from '../types.ts';

const PropertySensor = defineAsyncComponent(() => import('./PropertySensor.vue'));
const PropertyRadSensor = defineAsyncComponent(() => import('./PropertyRadSensor.vue'));
const PropertyChemSensor = defineAsyncComponent(() => import('./PropertyChemSensor.vue'));
const PropertyBioSensor = defineAsyncComponent(() => import('./PropertyBioSensor.vue'));

export default {
    install(api) {
        api.cot.sections.add({
            key: 'sensor',
            order: 700,
            component: PropertySensor,
            visible: (cot) => cot.properties.sensor !== undefined,
            add: {
                label: 'Add Sensor',
                icon: IconCone,
                property: 'sensor',
                value: () => ({})
            }
        });

        api.cot.sections.add({
            key: 'sensor-rad',
            order: 800,
            component: PropertyRadSensor,
            visible: (cot) => !!cot.properties.radsensordetail,
            props: ({ cot }) => ({ radsensordetail: cot.properties.radsensordetail })
        });

        api.cot.sections.add({
            key: 'sensor-chem',
            order: 900,
            component: PropertyChemSensor,
            visible: (cot) => !!cot.properties.chemsensordetail,
            props: ({ cot }) => ({ chemsensordetail: cot.properties.chemsensordetail })
        });

        api.cot.sections.add({
            key: 'sensor-bio',
            order: 1000,
            component: PropertyBioSensor,
            visible: (cot) => !!cot.properties.biosensordetail,
            props: ({ cot }) => ({ biosensordetail: cot.properties.biosensordetail })
        });
    }
} satisfies CorePlugin;
