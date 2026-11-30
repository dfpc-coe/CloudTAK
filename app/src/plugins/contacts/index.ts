import { IconUsers } from '@tabler/icons-vue';
import ContactManager from '../../base/contact.ts';
import { countBadge } from '../../stores/modules/menu.ts';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'contacts',
            name: 'home-menu-contacts',
            component: () => import('./MenuContacts.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'contacts',
            order: 300,
            label: 'Contacts',
            route: '/menu/contacts',
            tooltip: 'Contacts',
            description: 'Manage and search for contacts',
            icon: IconUsers,
            badge: countBadge(() => ContactManager.liveCount()),
        });
    }
} satisfies CorePlugin;
