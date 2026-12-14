import type { Static } from '@sinclair/typebox';
import type ConfigStateless from '../../config.js';
import { ContactDirection, ScimGroupDirection } from '../../../common/enums.js';
import type { ContactResponse } from '../../../common/types.js';
import { userMemberChannels, ensureMemberChannels } from '../../../common/control/tak-channels.js';
import { ProfileConfigDefaults } from './profile.js';

const Directions = {
    [ContactDirection.READ]: [ScimGroupDirection.OUT, ScimGroupDirection.BOTH],
    [ContactDirection.WRITE]: [ScimGroupDirection.IN, ScimGroupDirection.BOTH],
    [ContactDirection.ANY]: [ScimGroupDirection.IN, ScimGroupDirection.OUT, ScimGroupDirection.BOTH],
};

export default class ContactControl {
    config: ConfigStateless;

    constructor(config: ConfigStateless) {
        this.config = config;
    }

    /** Reject Channels the user is not a member of on the TAK Server */
    async ensureMember(email: string, channels: Array<number>): Promise<void> {
        ensureMemberChannels(await userMemberChannels(this.config, email, channels), channels, 'you are');
    }

    /** Members of the given TAK Channels, online or not */
    async list(query: {
        channels: Array<number>;
        direction: ContactDirection;
        filter: string;
        sort: 'name' | 'username';
        order: string;
        limit: number;
        page: number;
    }): Promise<{
        total: number;
        items: Array<Static<typeof ContactResponse>>;
    }> {
        const { direction, ...rest } = query;

        const list = await this.config.models.Profile.listContacts({
            ...rest,
            directions: Directions[direction],
        });

        const usernames = list.items.map(contact => contact.username);

        const [configs, presence] = await Promise.all([
            this.config.models.ProfileConfig.fromMany(usernames, ['tak::callsign', 'tak::phone', 'tak::group', 'tak::role']),
            this.config.hub.wsPresence(usernames),
        ]);

        return {
            total: list.total,
            items: list.items.map((contact) => {
                const settings = { ...ProfileConfigDefaults, ...configs.get(contact.username) };

                return {
                    ...contact,
                    name: contact.name || 'Unknown',
                    tak_callsign: String(settings['tak::callsign']),
                    tak_phone: String(settings['tak::phone']),
                    tak_group: settings['tak::group'],
                    tak_role: settings['tak::role'],
                    active: presence[contact.username]?.active ?? false,
                };
            }),
        };
    }
}
