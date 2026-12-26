import { sql } from 'drizzle-orm';
import type { InferSelectModel, SQL } from 'drizzle-orm';
import type Config from '../config.js';
import type {
    ConnectionFeature, ConnectionToken, CoreEventAssignment, CoreEventBoardColumn, CoreEventEffect,
    Data, LayerMapping, PaletteFeature, ProfileSession,
} from '../schema.js';
import { ChildControl } from './model.js';

/** Data Syncs of a Connection */
export class DataControl extends ChildControl<InferSelectModel<typeof Data>, number> {
    constructor(config: Config) {
        super(
            id => config.models.Data.from(id),
            data => data.connection,
            () => ({ status: 400, message: 'Data Sync does not belong to given Connection' }),
        );
    }
}

/** API Tokens of a Connection */
export class ConnectionTokenControl extends ChildControl<InferSelectModel<typeof ConnectionToken>, number> {
    constructor(config: Config) {
        super(
            id => config.models.ConnectionToken.from(id),
            token => token.connection,
            connection => ({ status: 400, message: `Token does not belong to Connection ${connection}` }),
        );
    }
}

/** Features are keyed by their Connection, so the Connection is part of the lookup */
export class ConnectionFeatureControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    async from(connection: number, id: string): Promise<InferSelectModel<typeof ConnectionFeature>> {
        return await this.config.models.ConnectionFeature.from(sql`
            id = ${id}
            AND connection = ${connection}
        `);
    }

    async fromUnchecked(where: SQL): Promise<InferSelectModel<typeof ConnectionFeature>> {
        return await this.config.models.ConnectionFeature.from(where);
    }
}

/** Mappings of a Layer */
export class LayerMappingControl extends ChildControl<InferSelectModel<typeof LayerMapping>, number> {
    constructor(config: Config) {
        super(
            id => config.models.LayerMapping.from(id),
            mapping => mapping.layer,
            () => ({ status: 404, message: 'Mapping does not belong to this layer' }),
        );
    }
}

/** Palette Features of a Mission Template */
export class PaletteFeatureControl extends ChildControl<InferSelectModel<typeof PaletteFeature>, string> {
    constructor(config: Config) {
        super(
            id => config.models.PaletteFeature.from(id),
            feature => feature.template,
            () => ({ status: 400, message: 'Palette feature does not belong to Mission Template specified' }),
        );
    }
}

/** Assignments of an Event */
export class CoreEventAssignmentControl extends ChildControl<InferSelectModel<typeof CoreEventAssignment>, string> {
    constructor(config: Config) {
        super(
            id => config.models.CoreEventAssignment.from(id),
            assignment => assignment.event,
            () => ({ status: 404, message: 'Assignment does not belong to this Event' }),
        );
    }
}

/** Effects of an Event */
export class CoreEventEffectControl extends ChildControl<InferSelectModel<typeof CoreEventEffect>, string> {
    constructor(config: Config) {
        super(
            id => config.models.CoreEventEffect.from(id),
            effect => effect.event,
            () => ({ status: 404, message: 'Effect does not belong to this Event' }),
        );
    }
}

/** Columns of a Board */
export class CoreEventBoardColumnControl extends ChildControl<InferSelectModel<typeof CoreEventBoardColumn>, string> {
    constructor(config: Config) {
        super(
            id => config.models.CoreEventBoardColumn.from(id),
            column => column.board,
            () => ({ status: 400, message: 'The Column belongs to a different Board' }),
        );
    }
}

/** Login sessions of a user */
export class ProfileSessionControl extends ChildControl<InferSelectModel<typeof ProfileSession>, string> {
    constructor(config: Config) {
        super(
            id => config.models.ProfileSession.from(id),
            session => session.username,
            () => ({ status: 404, message: 'Session not found' }),
        );
    }
}
