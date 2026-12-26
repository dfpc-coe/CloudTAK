import Modeler, { GenericList, GenericCountInput, GenericIterInput, GenericListInput } from '@openaddresses/batch-generic';
import Err from '@openaddresses/batch-error';
import { jsonBuildObject } from './utils.js';
import { StyleContainer } from '../style.js';
import { FilterContainer } from '../filter.js';
import { Layer_Priority } from '../enums.js';
import { Static, Type } from '@sinclair/typebox';
import { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { Connection, Integration, Layer, LayerIncoming, LayerOutgoing } from '../schema.js';
import { sql, eq, asc, desc, is, inArray, SQL } from 'drizzle-orm';

export const Layer_Config = Type.Object({
    timezone: Type.Optional(Type.Object({
        timezone: Type.String(),
    })),
});

export const AugmentedLayerOutgoing = Type.Object({
    layer: Type.Integer(),
    created: Type.String(),
    updated: Type.String(),
    environment: Type.Any(),
    ephemeral: Type.Record(Type.String(), Type.Any()),
    filters: FilterContainer,
    subscriptions: Type.Array(Type.String()),
});

export const AugmentedLayerIncoming = Type.Object({
    layer: Type.Integer(),
    created: Type.String(),
    updated: Type.String(),
    config: Layer_Config,
    cron: Type.Union([Type.Null(), Type.String()]),
    webhooks: Type.Boolean(),
    email: Type.Boolean(),
    email_senders: Type.Array(Type.String()),
    enabled_styles: Type.Boolean(),
    styles: StyleContainer,
    environment: Type.Any(),
    ephemeral: Type.Record(Type.String(), Type.Any()),
    data: Type.Union([Type.Null(), Type.Integer()]),
});

export const AugmentedLayer = Type.Object({
    id: Type.Integer(),
    status: Type.Optional(Type.String()),
    created: Type.String(),
    updated: Type.String(),
    connection: Type.Union([Type.Null(), Type.Integer()]),
    username: Type.Union([Type.Null(), Type.String()]),
    uuid: Type.String(),
    name: Type.String(),
    description: Type.String(),
    enabled: Type.Boolean(),
    protected: Type.Boolean(),
    logging: Type.Boolean(),
    task: Type.String({ description: 'Container tag as <integration prefix>-v<version>' }),
    version: Type.String(),
    schema: Type.String({ description: 'Version of the static Capabilities document the Task declares - 1.1 disables Legacy Styling in favour of Field Mapping, which applies only when the Layer holds feature:submit' }),
    integration: Type.Object({
        name: Type.String(),
        icon: Type.Union([Type.Null(), Type.String()], { description: 'Base64 Data URL of the Integration Icon' }),
    }),
    memory: Type.Integer(),
    timeout: Type.Integer(),
    vpc: Type.Boolean({ description: 'Attach the Lambda to the private VPC subnets - egress uses the static NAT addresses and internal resources are reachable' }),
    priority: Type.Enum(Layer_Priority),
    permissions: Type.Array(Type.String()),

    /** @deprecated Layer Templates were removed - always false, retained for ETL Task compatibility */
    template: Type.Boolean({
        description: 'Deprecated: Layer Templates have been removed - this value is always false',
    }),

    alarm_period: Type.Integer(),
    alarm_evals: Type.Integer(),
    alarm_points: Type.Integer(),

    parent: Type.Optional(Type.Object({
        id: Type.Integer(),
        name: Type.String(),
        enabled: Type.Boolean(),
    })),

    incoming: Type.Optional(AugmentedLayerIncoming),
    outgoing: Type.Optional(AugmentedLayerOutgoing),
});

export default class LayerModel extends Modeler<typeof Layer> {
    constructor(
        pool: PostgresJsDatabase<Record<string, unknown>>,
    ) {
        super(pool, Layer);
    }

    /**
     * Distinct Integration prefixes in use by at least one Layer
     */
    async tasks(): Promise<string[]> {
        const pgres = await this.pool
            .selectDistinct({
                prefix: Integration.prefix,
            })
            .from(Layer)
            .innerJoin(Integration, eq(Layer.task, Integration.id));

        return pgres.map(t => t.prefix);
    }

    /** Names of the given Layers keyed by id - Layers that do not exist are omitted */
    async names(ids: number[]): Promise<Map<number, string>> {
        const names = new Map<number, string>();
        if (!ids.length) return names;

        const layers = await this.pool.select({ id: Layer.id, name: Layer.name }).from(Layer).where(inArray(Layer.id, ids));
        for (const l of layers) names.set(l.id, l.name);

        return names;
    }

    /** Ids of the Layers of a Connection */
    async idsOfConnection(connection: number): Promise<number[]> {
        const layers = await this.pool.select({ id: Layer.id }).from(Layer).where(eq(Layer.connection, connection));

        return layers.map(l => l.id);
    }

    parse(input: Omit<Static<typeof AugmentedLayer>, 'template'>): Static<typeof AugmentedLayer> {
        const l = input as Static<typeof AugmentedLayer>;

        // Layer Templates have been removed but ETL Tasks still require the key to be present
        l.template = false;

        if (!l.parent || !l.parent.id) {
            delete l.parent;
        }

        if (l.incoming && l.incoming.layer) {
            if (typeof l.incoming.config === 'string') l.incoming.config = JSON.parse(l.incoming.config);
            if (typeof l.incoming.styles === 'string') l.incoming.styles = JSON.parse(l.incoming.styles);
            if (typeof l.incoming.ephemeral === 'string') l.incoming.ephemeral = JSON.parse(l.incoming.ephemeral);
            if (typeof l.incoming.environment === 'string') l.incoming.environment = JSON.parse(l.incoming.environment);
        } else {
            delete l.incoming;
        }

        if (l.outgoing && l.outgoing.layer) {
            if (typeof l.outgoing.ephemeral === 'string') l.outgoing.ephemeral = JSON.parse(l.outgoing.ephemeral);
            if (typeof l.outgoing.environment === 'string') l.outgoing.environment = JSON.parse(l.outgoing.environment);
            if (typeof l.outgoing.filters === 'string') l.outgoing.filters = JSON.parse(l.outgoing.filters);
        } else {
            delete l.outgoing;
        }

        return l;
    }

    async* augmented_iter(query: GenericIterInput = {}): AsyncGenerator<Static<typeof AugmentedLayer>> {
        const pagesize = query.pagesize || 100;
        let page = 0;

        let pgres;
        do {
            pgres = await this.augmented_list({
                page,
                limit: pagesize,
                order: query.order,
                where: query.where,
            });

            for (const row of pgres.items) {
                yield row as Static<typeof AugmentedLayer>;
            }

            page++;
        } while (pgres.items.length);
    }

    async augmented_from(id: unknown): Promise<Static<typeof AugmentedLayer>> {
        const pgres = await this.pool
            .select({
                id: Layer.id,
                uuid: Layer.uuid,
                priority: Layer.priority,
                created: Layer.created,
                updated: Layer.updated,
                username: Layer.username,
                name: Layer.name,
                description: Layer.description,
                enabled: Layer.enabled,
                protected: Layer.protected,
                logging: Layer.logging,
                task: sql<string>`${Integration.prefix} || '-v' || ${Layer.version}`,
                version: Layer.version,
                schema: Layer.schema,
                integration: jsonBuildObject({
                    name: Integration.name,
                    icon: Integration.logo,
                }),
                connection: Layer.connection,
                memory: Layer.memory,
                timeout: Layer.timeout,
                vpc: Layer.vpc,
                permissions: Layer.permissions,

                alarm_period: Layer.alarm_period,
                alarm_evals: Layer.alarm_evals,
                alarm_points: Layer.alarm_points,

                parent: jsonBuildObject({
                    id: Connection.id,
                    name: Connection.name,
                    enabled: Connection.enabled,
                }),

                incoming: jsonBuildObject({
                    layer: LayerIncoming.layer,
                    created: LayerIncoming.created,
                    updated: LayerIncoming.updated,
                    cron: LayerIncoming.cron,
                    webhooks: LayerIncoming.webhooks,
                    email: LayerIncoming.email,
                    email_senders: LayerIncoming.email_senders,
                    environment: LayerIncoming.environment,
                    ephemeral: LayerIncoming.ephemeral,
                    config: LayerIncoming.config,
                    data: LayerIncoming.data,
                    enabled_styles: LayerIncoming.enabled_styles,
                    styles: LayerIncoming.styles,
                }),

                outgoing: jsonBuildObject({
                    layer: LayerOutgoing.layer,
                    created: LayerOutgoing.created,
                    updated: LayerOutgoing.updated,
                    environment: LayerOutgoing.environment,
                    ephemeral: LayerOutgoing.ephemeral,
                    filters: LayerOutgoing.filters,
                    subscriptions: LayerOutgoing.subscriptions,
                }),
            })
            .from(Layer)
            .innerJoin(Integration, eq(Layer.task, Integration.id))
            .leftJoin(Connection, eq(Layer.connection, Connection.id))
            .leftJoin(LayerIncoming, eq(LayerIncoming.layer, Layer.id))
            .leftJoin(LayerOutgoing, eq(LayerOutgoing.layer, Layer.id))
            .where(is(id, SQL) ? id as SQL<unknown> : eq(this.requiredPrimaryKey(), id))
            .limit(1);

        if (pgres.length !== 1) throw new Err(404, null, `Item Not Found`);

        return this.parse(pgres[0] as Omit<Static<typeof AugmentedLayer>, 'template'>);
    }

    async augmented_count(query: GenericCountInput = {}): Promise<number> {
        const pgres = await this.pool
            .select({
                count: sql<string>`count(*) OVER()`.as('count'),
            })
            .from(Layer)
            .leftJoin(LayerIncoming, eq(LayerIncoming.layer, Layer.id))
            .leftJoin(LayerOutgoing, eq(LayerOutgoing.layer, Layer.id))
            .where(query.where);

        return pgres.length ? Number(pgres[0].count) : 0;
    }

    async augmented_list(query: GenericListInput = {}): Promise<GenericList<Static<typeof AugmentedLayer>>> {
        const order = query.order && query.order === 'desc' ? desc : asc;
        const orderBy = order(query.sort ? this.key(query.sort) : this.requiredPrimaryKey());

        const pgres = await this.pool
            .select({
                count: sql<string>`count(*) OVER()`.as('count'),
                id: Layer.id,
                uuid: Layer.uuid,
                priority: Layer.priority,
                created: Layer.created,
                updated: Layer.updated,
                username: Layer.username,
                name: Layer.name,
                description: Layer.description,
                enabled: Layer.enabled,
                protected: Layer.protected,
                logging: Layer.logging,
                task: sql<string>`${Integration.prefix} || '-v' || ${Layer.version}`,
                version: Layer.version,
                schema: Layer.schema,
                integration: jsonBuildObject({
                    name: Integration.name,
                    icon: Integration.logo,
                }),
                connection: Layer.connection,
                memory: Layer.memory,
                timeout: Layer.timeout,
                vpc: Layer.vpc,
                permissions: Layer.permissions,

                alarm_period: Layer.alarm_period,
                alarm_evals: Layer.alarm_evals,
                alarm_points: Layer.alarm_points,

                parent: jsonBuildObject({
                    id: Connection.id,
                    name: Connection.name,
                    enabled: Connection.enabled,
                }),

                incoming: jsonBuildObject({
                    layer: LayerIncoming.layer,
                    created: LayerIncoming.created,
                    updated: LayerIncoming.updated,
                    cron: LayerIncoming.cron,
                    webhooks: LayerIncoming.webhooks,
                    email: LayerIncoming.email,
                    email_senders: LayerIncoming.email_senders,
                    environment: LayerIncoming.environment,
                    ephemeral: LayerIncoming.ephemeral,
                    config: LayerIncoming.config,
                    data: LayerIncoming.data,
                    enabled_styles: LayerIncoming.enabled_styles,
                    styles: LayerIncoming.styles,
                }),

                outgoing: jsonBuildObject({
                    layer: LayerOutgoing.layer,
                    created: LayerOutgoing.created,
                    updated: LayerOutgoing.updated,
                    environment: LayerOutgoing.environment,
                    ephemeral: LayerOutgoing.ephemeral,
                    filters: LayerOutgoing.filters,
                    subscriptions: LayerOutgoing.subscriptions,
                }),
            })
            .from(Layer)
            .innerJoin(Integration, eq(Layer.task, Integration.id))
            .leftJoin(Connection, eq(Layer.connection, Connection.id))
            .leftJoin(LayerIncoming, eq(LayerIncoming.layer, Layer.id))
            .leftJoin(LayerOutgoing, eq(LayerOutgoing.layer, Layer.id))
            .where(query.where)
            .orderBy(orderBy)
            .limit(query.limit || 10)
            .offset((query.page || 0) * (query.limit || 10));

        if (pgres.length === 0) {
            return { total: 0, items: [] };
        } else {
            return {
                total: parseInt(pgres[0].count),
                items: pgres.map((t) => {
                    return this.parse(t as Omit<Static<typeof AugmentedLayer>, 'template'>);
                }),
            };
        }
    }
}
