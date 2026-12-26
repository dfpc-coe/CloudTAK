import Err from '@openaddresses/batch-error';
import { sql } from 'drizzle-orm';
import type { InferSelectModel, SQL } from 'drizzle-orm';
import type Config from '../config.js';
import { isOwner } from '../access.js';
import type { Requester } from '../access.js';
import type { ProfileFeature, ProfileInterest, ProfilePaging, ProfilePasskey, ProfileToken, ProfileVideo } from '../schema.js';
import { OwnedControl } from './model.js';

export class ProfileTokenControl extends OwnedControl<InferSelectModel<typeof ProfileToken>> {
    constructor(config: Config) {
        super(id => config.models.ProfileToken.from(id), { status: 403, message: 'You can only modify your own tokens' });
    }
}

export class ProfileInterestControl extends OwnedControl<InferSelectModel<typeof ProfileInterest>> {
    constructor(config: Config) {
        super(id => config.models.ProfileInterest.from(id), { status: 400, message: 'You did not create this interest area' });
    }
}

export class ProfilePagingControl extends OwnedControl<InferSelectModel<typeof ProfilePaging>> {
    constructor(config: Config) {
        super(id => config.models.ProfilePaging.from(id), { status: 403, message: 'You do not own this paging source' });
    }
}

export class ProfilePasskeyControl extends OwnedControl<InferSelectModel<typeof ProfilePasskey>> {
    constructor(config: Config) {
        super(id => config.models.ProfilePasskey.from(id), { status: 403, message: 'Cannot delete another user\'s passkey' });
    }
}

export class ProfileVideoControl extends OwnedControl<InferSelectModel<typeof ProfileVideo>> {
    constructor(config: Config) {
        super(id => config.models.ProfileVideo.from(id), { status: 404, message: 'Item Not Found' });
    }
}

/** Display and notification settings - only ever those of the requester */
export class ProfileConfigControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    async from(user: Requester, username: string): Promise<Record<string, unknown>> {
        if (!isOwner(user, { username })) throw new Err(403, null, 'You can only access your own settings');

        return await this.config.models.ProfileConfig.from(username);
    }

    async fromUnchecked(username: string): Promise<Record<string, unknown>> {
        return await this.config.models.ProfileConfig.from(username);
    }
}

/** Features are keyed by their owner, so the owner is part of the lookup */
export class ProfileFeatureControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    async from(user: Requester, id: string): Promise<InferSelectModel<typeof ProfileFeature>> {
        return await this.config.models.ProfileFeature.from(sql`
            id = ${id} AND username = ${user.email}
        `);
    }

    async fromUnchecked(where: SQL): Promise<InferSelectModel<typeof ProfileFeature>> {
        return await this.config.models.ProfileFeature.from(where);
    }
}
