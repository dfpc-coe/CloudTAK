import { IconUsers } from '@tabler/icons-vue';
import ContactManager from '../../base/contact.ts';
import { countBadge } from '../../stores/modules/menu.ts';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'contacts',
        label: 'Contacts',
        route: '/menu/contacts',
        tooltip: 'Contacts',
        description: 'Manage and search for contacts',
        icon: IconUsers,
        badge: countBadge(() => ContactManager.liveCount()),
    },
    routes: [{
        path: 'contacts',
        name: 'home-menu-contacts',
        component: () => import('../../components/CloudTAK/Menu/MenuContacts.vue')
    }]
} satisfies CorePlugin;
