import Auth, { AuthResource } from '../../../common/auth.js';
import type { AuthUser } from '../../../common/auth.js';
import { LayerMapping_Destination } from '../../../common/enums.js';
import type ConfigStateless from '../../config.js';
import EntityControl from './entity.js';

/** Access control for resources nested beneath a Core Entity of any kind */
export default class EntityKindControl {
    config: ConfigStateless;
    eventControl: EntityControl;
    deviceControl: EntityControl;

    constructor(config: ConfigStateless) {
        this.config = config;
        this.eventControl = new EntityControl(config, 'Event');
        this.deviceControl = new EntityControl(config, 'Device');
    }

    /**
     * Load the Entity's sharing columns and the access rules of its kind - a
     * token must also hold read access to that kind (`event:read` or `device:read`)
     */
    protected async entity(auth: AuthUser | AuthResource, id: string) {
        const entity = await this.config.models.CoreEntity.shared_from(id);
        const device = entity.kind === LayerMapping_Destination.COREDEVICE;

        await Auth.ensure_scope(this.config, auth, device ? 'device:read' : 'event:read');

        const control = device ? this.deviceControl : this.eventControl;
        const connection = auth instanceof AuthResource ? await control.resourceConnection(auth) : null;

        return { entity, control, connection };
    }

    /** The requester must be able to see the Entity */
    async ensureAccess(auth: AuthUser | AuthResource, id: string): Promise<void> {
        const { entity, control, connection } = await this.entity(auth, id);
        await control.ensureAccess(auth, entity, connection);
    }

    /** The requester must be able to edit the Entity */
    async ensureEditable(auth: AuthUser | AuthResource, id: string): Promise<void> {
        const { entity, control, connection } = await this.entity(auth, id);
        await control.ensureEditable(auth, entity, connection);
    }
}
