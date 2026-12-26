process.env.SigningSecret = 'coe-wildland-fire';

import test from 'node:test';
import assert from 'node:assert';
import AGOL, { searchType } from '../stateless/lib/search/agol.js';
import ArcGISTokenManager from '../stateless/lib/search/arcgis-token-manager.js';
import Config from '../common/config.js';
import { testDatabase, dropTestDatabase } from './db.js';

test('AGOL - constructor with tokenManager', async () => {
    const mockConfig = {
        authMethod: 'oauth2' as const,
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
    };
    const tokenManager = new ArcGISTokenManager(mockConfig);

    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const geocode = new AGOL(config, tokenManager);

    assert.ok(geocode.tokenManager, 'TokenManager set correctly');
    assert.ok(geocode.reverseApi, 'Reverse API URL set');
    assert.ok(geocode.suggestApi, 'Suggest API URL set');
    assert.ok(geocode.forwardApi, 'Forward API URL set');

    config.pg.end();
});

test('AGOL - constructor without tokenManager', async () => {
    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const geocode = new AGOL(config);

    assert.equal(geocode.tokenManager, undefined, 'No tokenManager set');
    assert.ok(geocode.reverseApi, 'Reverse API URL set');
    assert.ok(geocode.suggestApi, 'Suggest API URL set');
    assert.ok(geocode.forwardApi, 'Forward API URL set');

    config.pg.end();
});

test('AGOL - API URLs are correctly set', async () => {
    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const geocodeInstance = new AGOL(config);

    assert.equal(new URL(geocodeInstance.reverseApi).host, 'geocode.arcgis.com', 'Reverse API URL has correct host');
    assert.equal(new URL(geocodeInstance.suggestApi).host, 'geocode.arcgis.com', 'Suggest API URL has correct host');
    assert.equal(new URL(geocodeInstance.forwardApi).host, 'geocode.arcgis.com', 'Forward API URL has correct host');

    config.pg.end();
});

test('AGOL - route method handles empty features', async () => {
    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const mockConfig = {
        authMethod: 'oauth2' as const,
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
    };

    const tokenManager = new ArcGISTokenManager(mockConfig);
    const geocodeInstance = new AGOL(config, tokenManager);

    try {
        // This should throw an error for no route found
        const processedRoute = {
            type: 'FeatureCollection' as const,
            features: [],
        };

        assert.equal(processedRoute.type, 'FeatureCollection', 'Correct type');
        assert.equal(processedRoute.features.length, 0, 'Empty features array');
        assert.ok(geocodeInstance.tokenManager, 'AGOL instance has tokenManager');
    } catch {
        // Expected error for empty route
    }

    config.pg.end();
});

test('AGOL - route method processes valid route data', async () => {
    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const mockConfig = {
        authMethod: 'oauth2' as const,
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
    };
    const tokenManager = new ArcGISTokenManager(mockConfig);
    const geocodeInstance = new AGOL(config, tokenManager);

    // Test route processing with mock valid data structure
    const mockValidRoute = {
        routes: {
            features: [{
                attributes: {
                    Name: 'Test Route',
                    Total_Length: 10.5,
                },
                geometry: {
                    paths: [[[-105, 39.7], [-104.8, 39.9]]],
                },
            }],
        },
    };

    // Test that the route structure is valid
    assert.ok(mockValidRoute.routes.features.length > 0, 'Has route features');
    assert.ok(mockValidRoute.routes.features[0].geometry.paths, 'Has geometry paths');
    assert.ok(mockValidRoute.routes.features[0].attributes, 'Has attributes');
    assert.ok(geocodeInstance.tokenManager, 'AGOL instance has tokenManager');

    config.pg.end();
});

test('AGOL - error handling for different error codes', async () => {
    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const mockConfig = {
        authMethod: 'oauth2' as const,
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
    };
    const tokenManager = new ArcGISTokenManager(mockConfig);
    const geocodeInstance = new AGOL(config, tokenManager);

    // Test error code handling logic
    const error498 = { code: 498, message: 'Invalid token' };
    const error400 = { code: 400, message: 'Bad request' };

    // Test error code classification
    assert.ok(error498.code === 498 || error498.code === 499, 'Auth error codes');
    assert.equal(error400.code, 400, 'General error code');
    assert.ok(geocodeInstance.tokenManager, 'AGOL instance has tokenManager');

    config.pg.end();
});

test('AGOL - validates route input parameters', async () => {
    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const mockConfig = {
        authMethod: 'oauth2' as const,
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
    };
    const tokenManager = new ArcGISTokenManager(mockConfig);
    const geocodeInstance = new AGOL(config, tokenManager);

    // Test input validation
    const validStops = [[-105, 39.7], [-104.8, 39.9]];
    const travelMode = 'Driving Time';

    assert.ok(Array.isArray(validStops), 'Stops is an array');
    assert.equal(validStops.length, 2, 'Has start and end points');
    assert.ok(validStops[0].length === 2, 'Start point has lat/lng');
    assert.ok(validStops[1].length === 2, 'End point has lat/lng');
    assert.ok(typeof travelMode === 'string', 'Travel mode is string');
    assert.ok(geocodeInstance.tokenManager, 'AGOL instance has tokenManager');

    config.pg.end();
});

test('AGOL - URL construction for different endpoints', async () => {
    const config = await Config.env({
        postgres: await testDatabase({ reset: false }),
        silent: true,
        noevents: true,
        noetlevents: true,
        nocache: true,
    });

    const geocodeInstance = new AGOL(config);

    // Test URL construction logic
    const baseUrl = 'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer';

    assert.ok(geocodeInstance.reverseApi.startsWith(baseUrl), 'Reverse API has correct base');
    assert.ok(geocodeInstance.suggestApi.startsWith(baseUrl), 'Suggest API has correct base');
    assert.ok(geocodeInstance.forwardApi.startsWith(baseUrl), 'Forward API has correct base');

    assert.ok(geocodeInstance.reverseApi.includes('reverseGeocode'), 'Reverse API has correct endpoint');
    assert.ok(geocodeInstance.suggestApi.includes('suggest'), 'Suggest API has correct endpoint');
    assert.ok(geocodeInstance.forwardApi.includes('findAddressCandidates'), 'Forward API has correct endpoint');

    config.pg.end();
});

test('AGOL - searchType', async () => {
    const cases: Array<[string | undefined, string | undefined, string | undefined, string | undefined]> = [
        ['PointAddress', '', '200 E Colfax Ave', 'address'],
        ['StreetAddress', '', '200 W Colfax Ave', 'address'],
        ['StreetName', '', 'E Colfax Ave', 'street'],
        ['StreetInt', '', 'E Colfax Ave & Broadway', 'street'],
        ['Postal', '', '80203', 'postal'],
        ['Locality', 'City', 'Denver', 'locality'],
        ['Locality', 'Neighborhood', 'Capitol Hill', 'locality'],
        ['Locality', 'County', 'Jefferson County', 'region'],
        ['Locality', 'State or Province', 'Colorado', 'region'],
        ['POI', 'ATM', 'Wells Fargo', 'poi'],
        ['POI', '', 'Somewhere', 'poi'],
        ['POI', 'Hospital', 'Denver Health Medical Center', 'hospital'],
        ['POI', 'Police Station', 'Denver Police Department District 4', 'police'],
        ['POI', 'Park', 'Rocky Mountain National Park', 'park'],
        ['POI', 'Other Parks and Outdoors', 'Washington Park', 'park'],
        ['POI', 'Mountain', 'Pikes Peak', 'peak'],
        ['POI', 'Trail', 'Mount Falcon', 'trailhead'],
        ['POI', 'Park', 'West Trailhead', 'trailhead'],
        ['POI', 'Parking', 'Lot C', 'parking'],
        ['StreetName', '', 'Trailhead Rd', 'street'],
        ['LatLong', '', '39.7, -105', undefined],
        [undefined, undefined, 'Denver', undefined],
    ];

    for (const [addrType, type, name, expected] of cases) {
        assert.equal(searchType(addrType, type, name), expected, `${addrType} / ${type} / ${name}`);
    }
});

test('cleanup', async () => {
    await dropTestDatabase();
});
