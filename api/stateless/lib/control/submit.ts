import { sql } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import pointOnFeature from '@turf/point-on-feature';
import type { Feature as GeoJSONFeature, Geometry } from 'geojson';
import type { MappingFeature, MappedEvent, MappedDevice } from '../../../common/mapping.js';
import { LayerMapping_Destination } from '../../../common/enums.js';
import { splitEvent, mergeObject, END_NOW, DEFAULT_EXTERNAL_SYSTEM } from '../../../common/models/CoreEntity.js';
import type { ExternalId, Transaction } from '../../../common/models/CoreEntity.js';
import { splitDevice } from '../../../common/models/CoreDevice.js';
import { ensureWriteChannels } from '../../../common/control/tak-channels.js';
import { ETLEventAction } from '../../../common/etl-events.js';
import { notifyCoreEvent } from '../core-event.js';
import BoardControl from './board.js';
import { notifyCoreDevice } from '../core-device.js';
import type ConfigStateless from '../../config.js';

export interface SubmitOptions {
    /** Fields only applied when the record is created */
    createOnly?: Set<string>;
    /** Channels of the Connection - shared with records whose Mapping defines no channels & that are not shared yet */
    inherit?: () => Promise<number[]>;
    /** Channels the Connection can send to - mapped channels outside of them are rejected, null skips the check */
    writable?: () => Promise<Set<number> | null>;
}

/**
 * Persist CoreEntities & CoreDevices produced by the Layer Mappings of a submission
 *
 * Records are UPSERTed on their external ID within the Connection & kind - the
 * mapped value under the mapped system, falling back to the Feature ID under
 * the default system - records without one are always created
 */
export default class SubmitControl {
    config: ConfigStateless;

    constructor(config: ConfigStateless) {
        this.config = config;
    }

    async event(connection: number, feature: MappingFeature, mapped: MappedEvent, opts: SubmitOptions = {}): Promise<void> {
        const geometry = this.eventGeometry(feature);
        if (!geometry) throw new Err(400, null, 'CoreEvent requires a Feature geometry');

        const { channels, active, ...columns } = mapped;

        // active is a convenience over ended the way it is on PATCH /core/event - an explicit ended always wins
        const closing = columns.ended === undefined && active === false;
        if (columns.ended === undefined && active === true) columns.ended = null;

        // A value derived from a create only field is itself create only
        const createOnly = new Set(opts.createOnly);
        if (createOnly.has('active') && mapped.ended === undefined) createOnly.add('ended');

        const record = this.#record('CoreEvent', connection, feature, { ...columns, geometry }, createOnly);
        await this.#writable(channels, opts);
        const inherited = channels ? [] : await opts.inherit?.() ?? [];

        const values = splitEvent(closing ? { ...record.values, ended: sql`Now()` } : record.values);
        const set = splitEvent(record.set);
        if (closing && !createOnly.has('ended')) set.event.ended = END_NOW;

        const { id, inserted } = await this.config.pg.transaction(async (tx) => {
            const row = await this.config.models.CoreEntity.upsertByExternal(LayerMapping_Destination.COREEVENT, connection, record.external, values.entity, set.entity, tx);
            await this.config.models.CoreEntity.upsertSide(LayerMapping_Destination.COREEVENT, row.id, values.event, set.event, tx);
            await this.#channels(tx, row, channels, inherited, createOnly);
            return row;
        });

        const action = inserted ? ETLEventAction.Create : ETLEventAction.Update;

        this.config.models.CoreEntity.augmented_from(id).then(async (event) => {
            if (!inserted) await new BoardControl(this.config).unshare(event);
            notifyCoreEvent(this.config, action, event);
        }).catch((err) => {
            console.error(`not ok - failed to notify ${action} of Core Event ${id}:`, err);
        });
    }

    async device(connection: number, feature: MappingFeature, mapped: MappedDevice, opts: SubmitOptions = {}): Promise<void> {
        const { channels, ...columns } = mapped;

        const createOnly = new Set(opts.createOnly);

        // A submission without a geometry keeps the last known location
        const geometry = this.eventGeometry(feature);
        const record = this.#record('CoreDevice', connection, feature, { ...columns, ...(geometry ? { geometry } : {}) }, createOnly);
        await this.#writable(channels, opts);
        const inherited = channels ? [] : await opts.inherit?.() ?? [];

        const values = splitDevice(record.values);
        const set = splitDevice(record.set);

        const { id } = await this.config.pg.transaction(async (tx) => {
            const row = await this.config.models.CoreEntity.upsertByExternal(LayerMapping_Destination.COREDEVICE, connection, record.external, values.entity, set.entity, tx);
            await this.config.models.CoreEntity.upsertSide(LayerMapping_Destination.COREDEVICE, row.id, values.device, set.device, tx);
            await this.#channels(tx, row, channels, inherited, createOnly);
            return row;
        });

        notifyCoreDevice(this.config, id);
    }

    async #writable(channels: number[] | undefined, opts: SubmitOptions): Promise<void> {
        if (!channels?.length) return;

        const allowed = await opts.writable?.();
        if (allowed) ensureWriteChannels(allowed, channels, 'the Connection is');
    }

    /** Mapped Channels replace the record's, inherited Channels only fill in a record that has none */
    async #channels(tx: Transaction, row: { id: string; inserted: boolean }, channels: number[] | undefined, inherited: number[], createOnly: Set<string>): Promise<void> {
        if (channels && (row.inserted || !createOnly.has('channels'))) {
            await this.config.models.CoreEntity.setChannels(row.id, channels, tx);
        } else if (inherited.length && (row.inserted || !(await this.config.models.CoreEntity.countChannels(row.id, tx)))) {
            await this.config.models.CoreEntity.addChannels(row.id, inherited, tx);
        }
    }

    /**
     * Values to insert, the subset to overwrite when the external ID already
     * exists on the Connection & that external ID - create only fields are left
     * out of the overwrite and object columns are merged so their create only
     * properties survive
     */
    #record<T extends Omit<MappedEvent | MappedDevice, 'channels'>>(
        label: 'CoreEvent' | 'CoreDevice',
        connection: number,
        feature: MappingFeature,
        mapped: T,
        createOnly: Set<string>,
    ) {
        const featureId = feature.id ? String(feature.id) : undefined;

        const { external_id, ...fields } = mapped;

        const name = fields.name ?? (feature.properties?.callsign || featureId);
        const type = fields.type;

        const missing = [!name && 'name', !type && 'type'].filter(Boolean);
        if (!name || !type) throw new Err(400, null, `${label} Map did not produce: ${missing.join(', ')}`);

        const value = external_id?.value || featureId || '';
        const external: ExternalId | null = value ? { system: external_id?.system || DEFAULT_EXTERNAL_SYSTEM, value } : null;

        const set: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(fields)) {
            if (createOnly.has(key)) continue;

            if (key === 'geometry' || value === null || typeof value !== 'object' || Array.isArray(value)) {
                set[key] = value;
                continue;
            }

            const properties = Object.entries(value).filter(([property]) => !createOnly.has(`${key}.${property}`));
            if (!properties.length) continue;

            set[key] = mergeObject(key, Object.fromEntries(properties));
        }

        const metadata = feature.properties?.metadata ?? {};

        return {
            external,
            values: { ...fields, metadata, name, type, username: null, connection },
            set: { ...set, metadata, updated: sql`Now()` } as unknown as Partial<T>,
        };
    }

    /**
     * Point geometry of an Event - the Feature's own Point, or a point on the
     * surface of a LineString or Polygon
     */
    eventGeometry(feature: MappingFeature): { type: 'Point'; coordinates: [number, number] } | null {
        if (!feature.geometry) return null;

        const { coordinates } = feature.geometry.type === 'Point'
            ? feature.geometry
            : pointOnFeature({
                type: 'Feature',
                properties: {},
                geometry: feature.geometry as Geometry,
            } as GeoJSONFeature).geometry;

        return { type: 'Point', coordinates: [coordinates[0], coordinates[1]] };
    }
}
