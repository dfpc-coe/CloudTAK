import { IconMessage } from '@tabler/icons-vue';
import Chatroom from '../../base/chatroom.ts';
import { countBadge } from '../../stores/modules/menu.ts';
import type { CorePlugin } from '../types.ts';

export default {
    menu: {
        key: 'chats',
        label: 'Chats',
        route: '/menu/chats',
        tooltip: 'Chats',
        description: 'Open chat threads and history',
        icon: IconMessage,
        badge: countBadge(() => Chatroom.liveUnreadCount()),
    },
    routes: [{
        path: 'chats',
        name: 'home-menu-chats',
        component: () => import('./MenuChats.vue')
    },{
        path: 'chats/:chatroom',
        name: 'home-menu-chat',
        component: () => import('./MenuChat.vue')
    }]
} satisfies CorePlugin;
