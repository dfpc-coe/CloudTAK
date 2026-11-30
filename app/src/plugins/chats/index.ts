import { IconMessage } from '@tabler/icons-vue';
import Chatroom from '../../base/chatroom.ts';
import { countBadge } from '../../stores/modules/menu.ts';
import type { CorePlugin } from '../types.ts';

export default {
    install(api) {
        api.routes.add({
            path: 'chats',
            name: 'home-menu-chats',
            component: () => import('./MenuChats.vue')
        }, 'home-menu');

        api.routes.add({
            path: 'chats/:chatroom',
            name: 'home-menu-chat',
            component: () => import('./MenuChat.vue')
        }, 'home-menu');

        api.menu.add({
            key: 'chats',
            order: 900,
            label: 'Chats',
            route: '/menu/chats',
            tooltip: 'Chats',
            description: 'Open chat threads and history',
            icon: IconMessage,
            badge: countBadge(() => Chatroom.liveUnreadCount()),
        });
    }
} satisfies CorePlugin;
