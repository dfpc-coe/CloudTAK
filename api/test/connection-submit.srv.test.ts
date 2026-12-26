import test from 'node:test';
import assert from 'node:assert';
import jwt from 'jsonwebtoken';
import { eq, sql, getTableColumns } from 'drizzle-orm';
import type { IncomingMessage, ServerResponse } from 'node:http';
import Flight from './flight.js';
import { ConnectionFeature, CoreEntity, CoreEntityEvent, CoreEntityDevice, CoreEntityChannel, CoreEntityExternal } from '../common/schema.js';
import { EXTERNAL_IDS } from '../common/models/CoreEntity.js';
import { LayerMapping_Destination } from '../common/enums.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.integration('test-task');

flight.connection();

const layerToken = 'etl.' + jwt.sign({ access: 'layer', id: 1, internal: true }, 'coe-wildland-fire');
const otherLayerToken = 'etl.' + jwt.sign({ access: 'layer', id: 2, internal: true }, 'coe-wildland-fire');
const apiLayerToken = 'etl.' + jwt.sign({ access: 'layer', id: 3, internal: true }, 'coe-wildland-fire');

const externalIds = sql<Record<string, string>>`${EXTERNAL_IDS}`;

/** Events as flat rows across core_entity & core_entity_event with their external IDs */
function eventRows() {
    const { id, ...event } = getTableColumns(CoreEntityEvent);
    return flight.config!.pg.select({ ...getTableColumns(CoreEntity), ...event, id, external_ids: externalIds })
        .from(CoreEntity)
        .innerJoin(CoreEntityEvent, eq(CoreEntity.id, CoreEntityEvent.id));
}

/** Devices as flat rows across core_entity & core_entity_device with their external IDs */
function deviceRows() {
    const { id, ...device } = getTableColumns(CoreEntityDevice);
    return flight.config!.pg.select({ ...getTableColumns(CoreEntity), ...device, id, external_ids: externalIds })
        .from(CoreEntity)
        .innerJoin(CoreEntityDevice, eq(CoreEntity.id, CoreEntityDevice.id));
}

test('Setup: Create Layers', async () => {
    try {
        await flight.config!.models.Layer.generate({
            name: 'Submit Layer',
            task: 1,
            version: '1.0.0',
            connection: 1,
            permissions: ['event:*', 'device:*'],
        });

        await flight.config!.models.LayerIncoming.generate({
            layer: 1,
        });

        await flight.config!.models.Connection.generate({
            name: 'Other Connection',
            description: '',
            auth: { cert: 'cert', key: 'key' },
        });

        await flight.config!.models.Layer.generate({
            name: 'Other Layer',
            task: 1,
            version: '1.0.0',
            connection: 2,
        });

        // A 1.1 Task that talks to first-class APIs rather than submitting Features
        await flight.config!.models.Layer.generate({
            name: 'API Layer',
            task: 1,
            version: '1.1.0',
            connection: 1,
            schema: '1.1',
            permissions: ['video:*'],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - no auth', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            body: { type: 'FeatureCollection', schema: 'unit', features: [] },
        }, false);

        assert.equal(res.status, 401);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - layer token from another connection', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: otherLayerToken,
            },
            body: { type: 'FeatureCollection', schema: 'unit', features: [] },
        }, false);

        assert.equal(res.status, 401);
        assert.equal(res.body.message, 'Layer does not belong to this Connection');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - a 1.1 Layer token needs feature:submit', async () => {
    try {
        const body = { type: 'FeatureCollection', schema: 'unit', features: [] };

        const denied = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: { bearer: apiLayerToken },
            body,
        }, false);

        assert.equal(denied.status, 403);
        assert.equal(denied.body.message, 'Layer token does not have the feature:submit permission');

        await flight.config!.models.Layer.commit(3, { permissions: ['feature:submit', 'video:*'] });

        const granted = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: { bearer: apiLayerToken },
            body,
        }, true);

        assert.equal(granted.status, 200);

        // 1.0 Layers are never held to feature:submit
        await flight.config!.models.Layer.commit(3, { schema: '1.0', permissions: [] });

        const legacy = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: { bearer: apiLayerToken },
            body,
        }, true);

        assert.equal(legacy.status, 200);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - schema is required', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: { type: 'FeatureCollection', features: [] },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - invalid geometry type', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'unit',
                features: [{
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'MultiPoint', coordinates: [[0, 0]] },
                }],
            },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - empty', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: { type: 'FeatureCollection', schema: 'unit', features: [] },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body, {
            status: 200,
            message: 'No features found',
            submitted: 0,
            events: 0,
            devices: 0,
            errors: [],
            skipped: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - features without geometry are skipped', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'unit',
                features: [{
                    id: 'no-geom-1',
                    type: 'Feature',
                    properties: { callsign: 'Device One', type: 'a-f-G' },
                }, {
                    id: 'no-geom-2',
                    type: 'Feature',
                    properties: { callsign: 'Device Two' },
                    geometry: null,
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.equal(res.body.message, 'No features found');
        assert.equal(res.body.submitted, 0);
        assert.deepEqual(res.body.errors, []);
        assert.equal(res.body.skipped.length, 2);
        assert.equal(res.body.skipped[0].reason, 'Feature has no geometry');
        assert.equal(res.body.skipped[0].feature.id, 'no-geom-1');
        assert.equal(res.body.skipped[1].feature.id, 'no-geom-2');
        assert.equal(res.body.skipped[1].feature.geometry, null);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - features with geometry are archived with a layer token', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: layerToken,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'unit',
                features: [{
                    id: 'point-1',
                    type: 'Feature',
                    properties: { callsign: 'Point One', type: 'a-f-G', stale: 3600 },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }, {
                    id: 'poly-1',
                    type: 'Feature',
                    properties: { callsign: 'Poly One', type: 'u-d-f', stale: 3600 },
                    geometry: { type: 'Polygon', coordinates: [[[-105, 39], [-104, 39], [-104, 40], [-105, 39]]] },
                }, {
                    id: 'poly-1',
                    type: 'Feature',
                    properties: { callsign: 'Poly One Updated', type: 'u-d-f', stale: 3600 },
                    geometry: { type: 'Polygon', coordinates: [[[-105, 39], [-104, 39], [-104, 40], [-105, 39]]] },
                }, {
                    id: 'no-geom-3',
                    type: 'Feature',
                    properties: { callsign: 'Device Three' },
                    geometry: null,
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.errors, []);
        assert.equal(res.body.skipped.length, 1);
        assert.equal(res.body.skipped[0].feature.id, 'no-geom-3');

        const features = await flight.config!.pg
            .select()
            .from(ConnectionFeature)
            .orderBy(ConnectionFeature.id);

        assert.equal(features.length, 2);
        assert.equal(features[0].id, 'point-1');
        assert.equal(features[1].id, 'poly-1');
        assert.equal(features[1].geometry.type, 'Polygon');
        assert.equal(features[1].properties.callsign, 'Poly One Updated');
        assert.ok(features[1].geometry.type === 'Polygon' && features[1].geometry.coordinates[0].every(coord => coord.length === 3));
        assert.equal(features[0].connection, 1);
        assert.equal(features[0].layer, 1);
        assert.equal(features[0].properties.callsign, 'Point One');
        assert.ok(features[0].properties.flow?.['CloudTAK-Connection-1']);
        assert.ok(features[0].properties.flow?.['CloudTAK-Layer-1']);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - archive=false with a user token', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit?archive=false', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'unit',
                features: [{
                    id: 'point-2',
                    type: 'Feature',
                    properties: { callsign: 'Point Two', type: 'a-f-G', stale: 3600 },
                    geometry: { type: 'Point', coordinates: [-104, 40] },
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.errors, []);
        assert.deepEqual(res.body.skipped, []);

        const remaining = await flight.config!.models.ConnectionFeature.count();
        assert.equal(Number(remaining), 2);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - CoreFeature maps for the schema style the features', async () => {
    try {
        const models = flight.config!.models;

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'unit',
            destination: LayerMapping_Destination.COREFEATURE,
            name: 'Defaults',
            query: null,
            mapping: {
                callsign: '{{name}} ({{status}})',
                remarks: 'Unit {{name}}',
                point: { 'marker-color': '#00ff00' },
            },
        });

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'unit',
            destination: LayerMapping_Destination.COREFEATURE,
            name: 'Offline',
            query: 'properties.metadata.status = "offline"',
            mapping: {
                callsign: '{{name}}',
                remarks: 'OFFLINE',
                point: { 'marker-color': '#ff0000' },
            },
        });

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'unit',
            destination: LayerMapping_Destination.COREDEVICE,
            name: 'Device',
            query: 'properties.metadata.status = "sensor"',
            mapping: { name: '{{name}}', type: '10031000001211000000', status: '{{status}}' },
        });

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'incident',
            destination: LayerMapping_Destination.COREFEATURE,
            name: 'Other Schema',
            query: null,
            mapping: { callsign: 'WRONG SCHEMA' },
        });

        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: layerToken,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'unit',
                features: [{
                    id: 'unit-online',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { name: 'Alpha', status: 'online' } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }, {
                    id: 'unit-offline',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { name: 'Bravo', status: 'offline' } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }, {
                    id: 'unit-sensor',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { name: 'Charlie', status: 'sensor' } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.errors, []);
        assert.equal(res.body.submitted, 2);
        assert.equal(res.body.events, 0);
        assert.equal(res.body.devices, 1);

        const features = await flight.config!.pg
            .select()
            .from(ConnectionFeature);

        const byId = new Map(features.map(f => [f.id, f]));

        const online = byId.get('unit-online')!;
        assert.equal(online.properties.callsign, 'Alpha (online)');
        assert.equal(online.properties.remarks, 'Unit Alpha');
        assert.equal(String(online.properties['marker-color']).toLowerCase(), '#00ff00');

        const offline = byId.get('unit-offline')!;
        // Queries are mutually exclusive - the Offline Mapping replaces the default rather than layering over it
        assert.equal(offline.properties.callsign, 'Bravo');
        assert.equal(offline.properties.remarks, 'OFFLINE');
        assert.equal(String(offline.properties['marker-color']).toLowerCase(), '#ff0000');

        // A Feature directed to a CoreDevice is not styled or delivered as CoT
        assert.equal(byId.get('unit-sensor'), undefined);

        const devices = await deviceRows();
        assert.deepEqual(devices.map(d => [d.external_ids.default, d.name, d.status]), [
            ['unit-sensor', 'Charlie', 'sensor'],
        ]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - a user token has no Layer so no maps apply', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'unit',
                features: [{
                    id: 'unit-unstyled',
                    type: 'Feature',
                    properties: { callsign: 'Raw', type: 'a-f-G', stale: 3600, metadata: { name: 'Charlie', status: 'online' } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }],
            },
        }, true);

        assert.equal(res.status, 200);

        const features = await flight.config!.pg
            .select()
            .from(ConnectionFeature);

        const raw = features.find(f => f.id === 'unit-unstyled')!;
        assert.equal(raw.properties.callsign, 'Raw');
        assert.equal(raw.properties['marker-color'], undefined);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - CoreEntity & CoreDevice maps create records', async () => {
    try {
        const models = flight.config!.models;

        // The first matching query in insertion order wins so the most specific is created first
        await models.LayerMapping.generate({
            layer: 1,
            schema: 'incident',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'Severe',
            query: 'properties.metadata.severity > 3',
            mapping: {
                name: '{{title}}',
                type: '10031000001211000000',
                priority: 'critical',
                location: '{{address}}',
                remarks: 'Incident {{number}}',
                external_id: { value: 'inc-{{number}}' },
            },
        });

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'incident',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'Incident Defaults',
            query: 'properties.metadata.title != null',
            mapping: {
                name: '{{title}}',
                type: '10031000001211000000',
                priority: 'low',
                location: '{{address}}',
                remarks: 'Incident {{number}}',
                external_id: { value: 'inc-{{number}}' },
            },
        });

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'incident',
            destination: LayerMapping_Destination.COREDEVICE,
            name: 'Sensor',
            query: 'properties.metadata.sensor != null',
            mapping: {
                name: '{{sensor}}',
                type: '10031000001211000000',
                manufacturer: 'Acme',
                battery: '{{battery}}',
                simulated: false,
            },
        });

        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: layerToken,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'incident',
                features: [{
                    id: 'incident-1',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { title: 'Fire', address: '1 Main St', number: 1, severity: 5, sensor: 'Sensor A', battery: '80' } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }, {
                    id: 'incident-2',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { title: 'Flood', address: '', number: 2, severity: 1 } },
                    geometry: { type: 'Polygon', coordinates: [[[-105, 39], [-104, 39], [-104, 40], [-105, 39]]] },
                }, {
                    id: 'sensor-only',
                    type: 'Feature',
                    properties: { metadata: { number: 3, sensor: 'Sensor B', battery: '20' } },
                    geometry: null,
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.errors, []);
        assert.deepEqual(res.body.skipped, []);
        assert.equal(res.body.events, 2);
        assert.equal(res.body.devices, 1);
        assert.equal(res.body.submitted, 0, 'mapped Features are not delivered as CoT');

        const events = await eventRows();
        const byExternal = new Map(events.map(e => [e.external_ids.default, e]));

        assert.equal(events.length, 2);

        const fire = byExternal.get('inc-1')!;
        assert.equal(fire.name, 'Fire');
        assert.equal(fire.type, '10031000001211000000');
        assert.equal(fire.priority, 'critical');
        assert.equal(fire.location, '1 Main St');
        assert.equal(fire.remarks, 'Incident 1');
        assert.equal(fire.connection, 1);
        assert.equal(fire.username, null);
        assert.deepEqual(fire.metadata, { title: 'Fire', address: '1 Main St', number: 1, severity: 5, sensor: 'Sensor A', battery: '80' });
        assert.deepEqual(fire.geometry!.coordinates, [-105, 39]);

        const flood = byExternal.get('inc-2')!;
        assert.equal(flood.priority, 'low');
        assert.equal(flood.geometry!.type, 'Point');

        const devices = await deviceRows();
        assert.equal(devices.length, 2);

        // incident-1 matched the CoreEntity query first so is not also a Device
        assert.equal(devices.find(d => d.external_ids.default === 'incident-1'), undefined);

        const b = devices.find(d => d.external_ids.default === 'sensor-only')!;
        assert.equal(b.name, 'Sensor B');
        assert.equal(b.manufacturer, 'Acme');
        assert.equal(b.battery, 20);
        assert.equal(b.simulated, false);
        assert.equal(b.connection, 1);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - resubmitting updates the mapped records in place', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: layerToken,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'incident',
                features: [{
                    id: 'incident-1',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { title: 'Fire Contained', address: '1 Main St', number: 1, severity: 2 } },
                    geometry: { type: 'Point', coordinates: [-105.5, 39.5] },
                }, {
                    id: 'sensor-only',
                    type: 'Feature',
                    properties: { metadata: { number: 3, sensor: 'Sensor B', battery: '65' } },
                    geometry: null,
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.errors, []);
        assert.equal(res.body.events, 1);
        assert.equal(res.body.devices, 1);

        const events = await eventRows();
        assert.equal(events.length, 2);

        const fire = events.find(e => e.external_ids.default === 'inc-1')!;
        assert.equal(fire.name, 'Fire Contained');
        assert.equal(fire.priority, 'low');
        assert.deepEqual(fire.geometry!.coordinates, [-105.5, 39.5]);

        const devices = await deviceRows();
        assert.equal(devices.length, 2);
        assert.equal(devices.find(d => d.external_ids.default === 'sensor-only')!.battery, 65);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - concurrent submissions UPSERT a single record per external_id', async () => {
    try {
        const before = await eventRows();
        const fire = before.find(e => e.external_ids.default === 'inc-1')!;

        const responses = await Promise.all([1, 2, 3, 4, 5].map((i) => {
            return flight.fetch('/api/connection/1/submit', {
                method: 'POST',
                auth: {
                    bearer: layerToken,
                },
                body: {
                    type: 'FeatureCollection',
                    schema: 'incident',
                    features: [{
                        id: 'incident-1',
                        type: 'Feature',
                        properties: { type: 'a-f-G', stale: 3600, metadata: { title: `Fire ${i}`, address: '1 Main St', number: 1, severity: 2 } },
                        geometry: { type: 'Point', coordinates: [-105.5, 39.5] },
                    }, {
                        id: 'incident-9',
                        type: 'Feature',
                        properties: { type: 'a-f-G', stale: 3600, metadata: { title: `Landslide ${i}`, address: '', number: 9, severity: 1 } },
                        geometry: { type: 'Point', coordinates: [-106, 39] },
                    }],
                },
            }, true);
        }));

        for (const res of responses) {
            assert.equal(res.status, 200);
            assert.deepEqual(res.body.errors, []);
            assert.equal(res.body.events, 2);
        }

        const events = await eventRows();
        assert.equal(events.length, before.length + 1);
        assert.equal(events.filter(e => e.external_ids.default === 'inc-9').length, 1);

        // An UPSERT keeps the identity of the existing Event
        const updated = events.find(e => e.external_ids.default === 'inc-1')!;
        assert.equal(updated.id, fire.id);
        assert.equal(updated.created, fire.created);
        assert.match(updated.name, /^Fire \d$/);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - channels, style, links & active', async () => {
    try {
        const models = flight.config!.models;

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'dispatch',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'Calls',
            query: 'properties.metadata.kind = "call"',
            mapping: {
                name: '{{title}}',
                type: '10031000001211000000',
                priority: '{{severity}}',
                active: '{{open}}',
                external_id: { system: 'cad', value: 'call-{{number}}' },
                channels: [3, 7],
                style: { 'marker-color': '#ff0000', 'marker-opacity': '{{opacity}}' },
                links: [{ name: 'CAD {{number}}', url: 'https://cad.example.com/{{number}}' }],
            },
        });

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'dispatch',
            destination: LayerMapping_Destination.COREDEVICE,
            name: 'Units',
            query: 'properties.metadata.kind = "unit"',
            mapping: {
                name: '{{unit}}',
                type: '10031000001211000000',
                external_id: { value: 'unit-{{unit}}' },
                channels: [3],
            },
        });

        const submit = async (open: boolean, call: number | null) => {
            const res = await flight.fetch('/api/connection/1/submit', {
                method: 'POST',
                auth: {
                    bearer: layerToken,
                },
                body: {
                    type: 'FeatureCollection',
                    schema: 'dispatch',
                    features: [{
                        id: 'e1',
                        type: 'Feature',
                        properties: { metadata: { kind: 'unit', unit: 'E1', call } },
                        geometry: null,
                    }, {
                        id: 'c1',
                        type: 'Feature',
                        properties: { metadata: { kind: 'call', title: 'Structure Fire', severity: 'High', open: String(open), opacity: '0.5', number: 77 } },
                        geometry: { type: 'Point', coordinates: [-105, 39] },
                    }],
                },
            }, true);

            assert.equal(res.status, 200);
            assert.deepEqual(res.body.errors, []);
            assert.equal(res.body.events, 1);
            assert.equal(res.body.devices, 1);

            const [event] = (await eventRows()).filter(e => e.external_ids.cad === 'call-77');
            const [device] = (await deviceRows()).filter(d => d.external_ids.default === 'unit-E1');

            return { event, device };
        };

        const opened = await submit(true, 77);

        assert.equal(opened.event.priority, 'high');
        assert.equal(opened.event.ended, null);
        assert.deepEqual(opened.event.style, { 'marker-color': '#ff0000', 'marker-opacity': 0.5 });
        assert.deepEqual(opened.event.links, [{ name: 'CAD 77', url: 'https://cad.example.com/77' }]);
        assert.equal(opened.device.name, 'E1');
        assert.equal(opened.device.geometry, null, 'a Device submitted without a geometry is unlocated');

        const augmented = await models.CoreEntity.augmented_from(opened.event.id);
        assert.equal(augmented.active, true);
        assert.deepEqual(augmented.channels, [3, 7]);
        assert.deepEqual((await models.CoreDevice.augmented_from(opened.device.id)).channels, [3]);

        const closed = await submit(false, null);

        assert.equal(closed.event.id, opened.event.id);
        assert.equal((await models.CoreEntity.augmented_from(closed.event.id)).active, false);
        assert.ok(closed.event.ended, 'closing an Event stamps ended');
        assert.deepEqual((await models.CoreEntity.augmented_from(closed.event.id)).channels, [3, 7]);

        const reclosed = await submit(false, null);
        assert.equal(reclosed.event.ended, closed.event.ended, 'the original end time is preserved');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - ended as seconds from submission is pushed out by every submission', async () => {
    try {
        const models = flight.config!.models;

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'cad',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'CAD',
            query: null,
            mapping: {
                name: '{{title}}',
                type: '10031000001211000000',
                external_id: { value: 'cad-{{number}}' },
                ended: 1800,
            },
        });

        const submit = async () => {
            const res = await flight.fetch('/api/connection/1/submit', {
                method: 'POST',
                auth: {
                    bearer: layerToken,
                },
                body: {
                    type: 'FeatureCollection',
                    schema: 'cad',
                    features: [{
                        id: 'cad-1',
                        type: 'Feature',
                        properties: { metadata: { title: 'Alarm', number: 1 } },
                        geometry: { type: 'Point', coordinates: [-105, 39] },
                    }],
                },
            }, true);

            assert.equal(res.status, 200);
            assert.deepEqual(res.body.errors, []);

            const [event] = (await eventRows()).filter(e => e.external_ids.default === 'cad-1');
            return event;
        };

        const created = await submit();
        assert.ok(created.ended, 'ended set from submission time');
        assert.equal((await models.CoreEntity.augmented_from(created.id)).active, true, 'active until ended');

        await new Promise(resolve => setTimeout(resolve, 10));

        const pushed = await submit();
        assert.equal(pushed.id, created.id);
        assert.ok(new Date(pushed.ended!).getTime() > new Date(created.ended!).getTime(), 'resubmitting pushes ended out');

        // The feed goes quiet & the end time passes
        await models.CoreEntity.commitEvent(created.id, { ended: new Date(Date.now() - 1000).toISOString() });
        assert.equal((await models.CoreEntity.augmented_from(created.id)).active, false, 'ended in the past');

        // The feed resumes
        await submit();
        assert.equal((await models.CoreEntity.augmented_from(created.id)).active, true, 'a new ended reopens the Event');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - 400 for mapped channels the Connection is not a member of', async () => {
    try {
        const models = flight.config!.models;

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'stale-channels',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'Stale Channels',
            query: null,
            mapping: {
                name: '{{title}}',
                type: '10031000001211000000',
                channels: [7, 99],
            },
        });

        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: layerToken,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'stale-channels',
                features: [{
                    id: 'stale-1',
                    type: 'Feature',
                    properties: { metadata: { title: 'Stale' } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }],
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.events, 0);
        assert.equal(res.body.errors.length, 1);
        assert.equal(res.body.errors[0].error, 'channels contains Channels that do not exist or that the Connection is not able to send to: 99');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - update: false fields are only applied when the record is created', async () => {
    try {
        const models = flight.config!.models;

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'hydrant',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'Hydrants',
            query: null,
            mapping: {
                name: { value: '{{title}}', update: false },
                type: '10031000001211000000',
                remarks: '{{notes}}',
                active: { value: '{{open}}', update: false },
                channels: { value: [3], update: false },
                style: {
                    'icon': { value: 'abc:Fire/hydrant.png', update: false },
                    'marker-color': '{{colour}}',
                },
            },
        });

        const submit = async (metadata: Record<string, unknown>) => {
            const res = await flight.fetch('/api/connection/1/submit', {
                method: 'POST',
                auth: {
                    bearer: layerToken,
                },
                body: {
                    type: 'FeatureCollection',
                    schema: 'hydrant',
                    features: [{
                        id: 'hydrant-1',
                        type: 'Feature',
                        properties: { metadata },
                        geometry: { type: 'Point', coordinates: [-105, 39] },
                    }],
                },
            }, true);

            assert.equal(res.status, 200);
            assert.deepEqual(res.body.errors, []);

            const [event] = (await eventRows()).filter(e => e.external_ids.default === 'hydrant-1');
            return event;
        };

        const created = await submit({ title: 'Hydrant', notes: 'Installed', open: 'true', colour: '#0000ff' });

        assert.equal(created.name, 'Hydrant');
        assert.deepEqual(created.style, { 'icon': 'abc:Fire/hydrant.png', 'marker-color': '#0000ff' });

        // A user renames the Event, closes it, restyles it & shares it with another Channel
        await models.CoreEntity.commitEvent(created.id, {
            name: 'Hydrant (Main St)',
            ended: '2026-01-01T00:00:00.000Z',
            style: { 'icon': 'abc:Fire/custom.png', 'marker-color': '#0000ff', 'marker-opacity': 0.5 },
        });
        await flight.config!.pg.insert(CoreEntityChannel).values({ entity: created.id, channel: BigInt(9) });

        const updated = await submit({ title: 'Hydrant Renamed Upstream', notes: 'Flow tested', open: 'true', colour: '#00ff00' });

        assert.equal(updated.id, created.id);
        assert.equal(updated.remarks, 'Flow tested', 'fields update by default');
        assert.equal(updated.name, 'Hydrant (Main St)');
        assert.equal((await models.CoreEntity.augmented_from(updated.id)).active, false);
        assert.ok(updated.ended, 'ended is derived from a create only active so is left alone');
        assert.deepEqual(updated.style, { 'icon': 'abc:Fire/custom.png', 'marker-color': '#00ff00', 'marker-opacity': 0.5 });
        assert.deepEqual((await models.CoreEntity.augmented_from(created.id)).channels, [3, 9]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - records inherit the Channels of the Connection when the Mapping defines none', async () => {
    try {
        const models = flight.config!.models;

        let groups = [
            { name: 'Ops', direction: 'IN', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
            { name: 'Ops', direction: 'OUT', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
            { name: 'Inactive', direction: 'IN', created: '2026-01-01', type: 'SYSTEM', bitpos: 6, active: false },
        ];

        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({ version: '3', type: 'com.bbn.marti.remote.groups.Group', data: groups }));
            response.end();
            return true;
        });
        await flight.refreshChannels(1);

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'inherit',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'No Channels',
            query: null,
            mapping: { name: '{{title}}', type: '10031000001211000000' },
        });

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'inherit',
            destination: LayerMapping_Destination.COREDEVICE,
            name: 'No Channels',
            query: 'properties.metadata.kind = "device"',
            mapping: { name: '{{title}}', type: '10031000001211000000' },
        });

        const submit = async () => {
            const res = await flight.fetch('/api/connection/1/submit', {
                method: 'POST',
                auth: {
                    bearer: layerToken,
                },
                body: {
                    type: 'FeatureCollection',
                    schema: 'inherit',
                    features: [{
                        id: 'inherit-1',
                        type: 'Feature',
                        properties: { metadata: { title: 'Inherited' } },
                        geometry: { type: 'Point', coordinates: [-105, 39] },
                    }, {
                        id: 'inherit-2',
                        type: 'Feature',
                        properties: { metadata: { title: 'Inherited', kind: 'device' } },
                        geometry: null,
                    }],
                },
            }, true);

            assert.equal(res.status, 200);
            assert.deepEqual(res.body.errors, []);

            const [event] = (await eventRows()).filter(e => e.external_ids.default === 'inherit-1');
            const [device] = (await deviceRows()).filter(d => d.external_ids.default === 'inherit-2');

            return {
                event: (await models.CoreEntity.augmented_from(event.id)).channels,
                device: (await models.CoreDevice.augmented_from(device.id)).channels,
            };
        };

        assert.deepEqual(await submit(), { event: [4], device: [4] });

        // Records that are already shared keep their Channels when the Connection's change
        groups = [{ name: 'Other', direction: 'IN', created: '2026-01-01', type: 'SYSTEM', bitpos: 8, active: true }];
        await flight.refreshChannels(1);
        assert.deepEqual(await submit(), { event: [4], device: [4] });

        // Records left without any Channels inherit them again
        await flight.config!.pg.delete(CoreEntityChannel);
        assert.deepEqual(await submit(), { event: [8], device: [8] });

        flight.tak.mockMarti.shift();
        await flight.refreshChannels(1);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - a CoreEntity map that cannot produce a type is reported per feature', async () => {
    try {
        const models = flight.config!.models;

        await models.LayerMapping.generate({
            layer: 1,
            schema: 'alert',
            destination: LayerMapping_Destination.COREEVENT,
            name: 'No Type',
            query: null,
            mapping: { remarks: '{{text}}' },
        });

        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: {
                bearer: layerToken,
            },
            body: {
                type: 'FeatureCollection',
                schema: 'alert',
                features: [{
                    id: 'alert-1',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { text: 'Hello' } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }, {
                    id: 'alert-2',
                    type: 'Feature',
                    properties: { metadata: { text: 'No geometry' } },
                }],
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.submitted, 0, 'a Feature directed to a CoreEntity is not delivered as CoT');
        assert.equal(res.body.events, 0);
        assert.equal(res.body.errors.length, 2);
        assert.equal(res.body.errors[0].error, 'CoreEvent Map did not produce: type');
        assert.equal(res.body.errors[0].feature.id, 'alert-1');
        assert.equal(res.body.errors[1].error, 'CoreEvent requires a Feature geometry');
        assert.equal(res.body.errors[1].feature.id, 'alert-2');
        assert.deepEqual(res.body.skipped, []);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - a Layer token needs the permissions of its mapped record types', async () => {
    try {
        const models = flight.config!.models;

        await models.Layer.commit(1, { permissions: ['event:*', 'device:create'] });

        const body = {
            type: 'FeatureCollection',
            schema: 'incident',
            features: [{
                id: 'incident-unpermitted',
                type: 'Feature',
                properties: { type: 'a-f-G', stale: 3600, metadata: { title: 'Fire', number: 50, severity: 5, sensor: 'Sensor Z' } },
                geometry: { type: 'Point', coordinates: [-105, 39] },
            }],
        };

        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: { bearer: layerToken },
            body,
        }, false);

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'Layer token does not have the device:update permission required by its CoreDevice Mappings');
        assert.equal(await flight.config!.pg.$count(CoreEntityExternal, eq(CoreEntityExternal.value, 'inc-50')), 0);

        // Schemas without CoreEntity or CoreDevice Mappings need no permissions
        await models.Layer.commit(1, { permissions: [] });

        const unmapped = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: { bearer: layerToken },
            body: { ...body, schema: 'unmapped' },
        }, true);

        assert.equal(unmapped.status, 200);

        await models.Layer.commit(1, { permissions: ['event:*', 'device:*'] });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/connection/1/submit - a paused Connection does not persist mapped records', async () => {
    try {
        const models = flight.config!.models;

        await models.Connection.commit(1, { enabled: false });

        const res = await flight.fetch('/api/connection/1/submit', {
            method: 'POST',
            auth: { bearer: layerToken },
            body: {
                type: 'FeatureCollection',
                schema: 'incident',
                features: [{
                    id: 'incident-paused',
                    type: 'Feature',
                    properties: { type: 'a-f-G', stale: 3600, metadata: { title: 'Fire', number: 51, severity: 5 } },
                    geometry: { type: 'Point', coordinates: [-105, 39] },
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.equal(res.body.message, 'Received but Connection Paused');
        assert.equal(res.body.events, 0);
        assert.equal(await flight.config!.pg.$count(CoreEntityExternal, eq(CoreEntityExternal.value, 'inc-51')), 0);

        await models.Connection.commit(1, { enabled: true });
    } catch (err) {
        assert.ifError(err);
    }
});

flight.landing();
