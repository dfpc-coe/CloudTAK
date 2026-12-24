import type { InferSelectModel } from 'drizzle-orm';
import type Config from '../config.js';
import type { Integration } from '../schema.js';
import { SharedControl } from './model.js';

type Models = Config['models'];

export class IntegrationControl extends SharedControl<InferSelectModel<typeof Integration>, number> {
    constructor(config: Config) {
        super(id => config.models.Integration.from(id));
    }
}

export class MissionTemplateControl extends SharedControl<Awaited<ReturnType<Models['MissionTemplate']['augmented_from']>>, string> {
    constructor(config: Config) {
        super(id => config.models.MissionTemplate.augmented_from(id));
    }
}

export class MissionTemplateLogControl extends SharedControl<Awaited<ReturnType<Models['MissionTemplateLog']['augmented_from']>>, string> {
    constructor(config: Config) {
        super(id => config.models.MissionTemplateLog.augmented_from(id));
    }
}
