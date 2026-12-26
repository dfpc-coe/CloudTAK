import type { InferSelectModel } from 'drizzle-orm';
import type Config from '../config.js';
import type { Errors, Setting } from '../schema.js';
import { AdminControl } from './model.js';

export class SettingControl extends AdminControl<InferSelectModel<typeof Setting>, string> {
    constructor(config: Config) {
        super(key => config.models.Setting.from(key));
    }
}

export class ErrorsControl extends AdminControl<InferSelectModel<typeof Errors>, number> {
    constructor(config: Config) {
        super(id => config.models.Errors.from(id));
    }
}
