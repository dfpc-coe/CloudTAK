import test from 'node:test';
import assert from 'node:assert';
import { EsriBase } from '../stateless/lib/esri.js';

test('EsriBase.headersFor - token only goes to the service origin', () => {
    const esri = new EsriBase('https://gis.example.com/arcgis/rest/services/Stations/FeatureServer/0');
    esri.token = { token: 'secret', referer: 'https://cloudtak.example.com', expires: 0 } as typeof esri.token;

    assert.deepEqual(esri.headersFor('https://gis.example.com/arcgis/rest/services/Stations/FeatureServer/0/images/abc'), {
        referer: 'https://cloudtak.example.com',
        'x-esri-authorization': 'Bearer secret',
    });
    assert.deepEqual(esri.headersFor('https://evil.example.net/abc.png'), {});
    assert.deepEqual(esri.headersFor('http://gis.example.com/abc.png'), {});
    assert.deepEqual(esri.headersFor('not a url'), {});
});
