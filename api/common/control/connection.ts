import Err from '@openaddresses/batch-error';
import { X509Certificate } from 'crypto';
import type { InferSelectModel } from 'drizzle-orm';
import Auth from '../auth.js';
import type { AuthResource, AuthUser } from '../auth.js';
import type Config from '../config.js';
import type { Connection } from '../schema.js';

export default class ConnectionControl {
    /** A Connection for a System Admin, an Agency Admin of its Agency, or a Layer token of one of its Layers */
    static async from(config: Config, auth: AuthUser | AuthResource, id: number): Promise<InferSelectModel<typeof Connection>> {
        return (await Auth.is_connection_auth(config, auth, id)).connection;
    }

    static async fromUnchecked(config: Config, id: number): Promise<InferSelectModel<typeof Connection>> {
        return await config.models.Connection.from(id);
    }

    /**
     * Compute the TAK UID for a Machine Connection from its client
     * certificate, matching the identity the pooled connection would present
     */
    static uid(cert: string): string {
        const x509 = new X509Certificate(cert);
        return (x509.subject || '').split('\n').reverse().join(',');
    }

    static assertWritable(connection: { readonly: boolean }): void {
        if (connection.readonly) throw new Err(400, null, 'Connection is Read-Only mode');
    }
}
