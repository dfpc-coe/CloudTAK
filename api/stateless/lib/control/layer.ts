import Err from '@openaddresses/batch-error';
import { Static } from '@sinclair/typebox';
import { eq, InferSelectModel } from 'drizzle-orm';
import { Connection, Integration } from '../../../common/schema.js';
import Alarm from '../aws/alarm.js';
import type { InferInsertModel } from 'drizzle-orm';
import Lambda from '../aws/lambda.js';
import ECR from '../aws/ecr.js';
import CloudFormation from '../aws/cloudformation.js';
import LayerDeploy from '../aws/layer-deploy.js';
import Config from '../../../common/config.js';
import { LayerResponse, LayerUpdateManagementItemResponse } from '../../../common/types.js';
import { Layer, LayerIncoming, LayerOutgoing } from '../../../common/schema.js';
import CommonLayerControl from '../../../common/control/layer.js';
import ConnectionControl from '../../../common/control/connection.js';
import type { StaticCapabilitiesDocument } from '@tak-ps/etl';
import Auth, { AuthUser } from '../../../common/auth.js';
import type { AuthResource } from '../../../common/auth.js';

export default class LayerControl {
    config: Config;
    alarm: Alarm;

    constructor(config: Config) {
        this.config = config;
        this.alarm = new Alarm(config.StackName);
    }

    async from(
        connection: InferSelectModel<typeof Connection> | number | null,
        layerid: number,
    ): Promise<Static<typeof LayerResponse>> {
        if (typeof connection === 'number') {
            connection = await this.config.models.Connection.from(connection);
        }

        if (connection) ConnectionControl.assertWritable(connection);

        const layer = await this.config.models.Layer.augmented_from(layerid);

        if (connection && layer.connection !== connection.id) {
            throw new Err(400, null, 'Layer does not belong to this connection');
        }

        return layer;
    }

    /** A Layer for its own token, or for a user who may manage its Connection - System Admins only when it has none */
    async fromAuth(auth: AuthUser | AuthResource, layerid: number): Promise<Static<typeof LayerResponse>> {
        const layer = await this.config.models.Layer.augmented_from(layerid);

        if (auth instanceof AuthUser) {
            if (layer.connection === null) {
                if (!auth.is_admin()) throw new Err(401, null, 'User must be a System Administrator to access this resource');
            } else {
                await Auth.is_connection_auth(this.config, auth, layer.connection);
            }
        }

        return layer;
    }

    async fromUnchecked(layerid: number): Promise<Static<typeof LayerResponse>> {
        return await this.config.models.Layer.augmented_from(layerid);
    }

    static normalizeSenders(senders?: Array<string>): Array<string> | undefined {
        if (!senders) return undefined;
        return Array.from(new Set(senders.map(sender => sender.trim().toLowerCase())));
    }

    async deploy(layer: Static<typeof LayerResponse>): Promise<void> {
        const stack = Lambda.generate(this.config, layer);
        await LayerDeploy.apply(this.config, layer.id, stack);
    }

    async listUpdates(): Promise<Array<Static<typeof LayerUpdateManagementItemResponse>>> {
        const { tasks } = await ECR.versions();
        const items: Array<Static<typeof LayerUpdateManagementItemResponse>> = [];
        const deployed = await CloudFormation.deployed(this.config);

        for await (const layer of this.config.models.Layer.augmented_iter({ pagesize: 100 })) {
            const match = String(layer.task).match(/^(.*)-v([0-9]+\.[0-9]+\.[0-9]+)$/);
            const taskPrefix = match?.[1] || String(layer.task);
            const currentVersion = match?.[2] || String(layer.task);
            const latestVersion = tasks.get(taskPrefix)?.[0] || null;

            items.push({
                id: layer.id,
                name: layer.name,
                task_prefix: taskPrefix,
                current_version: currentVersion,
                latest_version: latestVersion,
                has_update: Boolean(latestVersion && latestVersion !== currentVersion),
                has_stack: deployed.has(layer.id),
                connection: layer.connection,
                parent_name: layer.parent?.name || null,
            });
        }

        items.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);

        return items;
    }

    /**
     * The Capabilities document embedded in the container image of a
     * `name-v<major>.<minor>.<patch>` task - null if the task or document is absent
     */
    async capabilities(task: string): Promise<StaticCapabilitiesDocument | null> {
        const match = task.match(/^(.+)-v([0-9]+\.[0-9]+\.[0-9]+)$/);
        if (!match) return null;

        return await ECR.capabilities(match[1], match[2]);
    }

    /**
     * Resolve a `<prefix>-v<major>.<minor>.<patch>` container tag to the registered
     * Integration it belongs to and the version it names
     */
    async resolve(task: string): Promise<{
        integration: InferSelectModel<typeof Integration>;
        version: string;
    }> {
        const match = task.match(/^(.+)-v(\d+\.\d+\.\d+)$/);
        if (!match) {
            throw new Err(400, null, 'Layer Task must be in the format name-v<major>.<minor>.<patch>');
        }

        const integrations = await this.config.models.Integration.list({
            limit: 1,
            where: eq(Integration.prefix, match[1]),
        });

        if (!integrations.items.length) {
            throw new Err(400, null, `Integration ${match[1]} is not registered`);
        }

        return {
            integration: integrations.items[0],
            version: match[2],
        };
    }

    async generate(
        input: Omit<InferInsertModel<typeof Layer>, 'task' | 'version'> & { task: string },
        opts?: {
            alarms?: boolean;
            incoming?: Omit<InferInsertModel<typeof LayerIncoming>, 'layer'>;
            outgoing?: Omit<InferInsertModel<typeof LayerOutgoing>, 'layer'>;
        },
    ): Promise<Static<typeof LayerResponse>> {
        const { integration, version } = await this.resolve(input.task);

        if (!await ECR.exists(input.task)) {
            throw new Err(400, null, `Layer Task ${input.task} does not exist in AWS Container Registry`);
        }

        const capabilities = await this.capabilities(input.task);

        const base = await this.config.models.Layer.generate({
            ...input,
            task: integration.id,
            version,
            schema: CommonLayerControl.schemaVersion(capabilities),
        });

        if (opts && opts.incoming) {
            await this.config.models.LayerIncoming.generate({
                ...opts.incoming,
                layer: base.id,
            });
        }

        if (opts && opts.outgoing) {
            await this.config.models.LayerOutgoing.generate({
                ...opts.outgoing,
                ...(capabilities ? { subscriptions: CommonLayerControl.outgoingSubscriptions(capabilities) } : {}),
                layer: base.id,
            });
        }

        const layer = await this.config.models.Layer.augmented_from(base.id);

        try {
            const stack = Lambda.generate(this.config, layer);
            await CloudFormation.create(this.config, layer.id, stack);
        } catch (err) {
            console.error(err);
        }

        let status = 'unknown';
        if (this.config.StackName !== 'test' && opts && opts.alarms === true) {
            try {
                status = await this.alarm.get(layer.id);
            } catch (err) {
                console.error(err);
            }
        }

        return {
            status,
            ...layer,
        };
    }
}
