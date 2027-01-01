import { IconMessage } from '@tabler/icons-vue';
import router from '../../router.ts';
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

        api.feature.actions.add({
            key: 'chat',
            order: 450,
            subjects: ['cot'],
            menu: true,
            label: 'Chat',
            icon: IconMessage,
            visible: ({ subject }) => !!subject.cot.properties.group && !subject.cot.is_self,
            onClick: ({ subject }) => router.push(`/menu/chats/new?callsign=${subject.cot.properties.callsign}&uid=${subject.cot.id}`)
        });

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
