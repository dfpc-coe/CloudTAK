import test from 'node:test';
import assert from 'node:assert';
import Sinon from 'sinon';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

/** What the location route submits to the hub for a fix */
async function submit(method: 'PUT' | 'POST', fix: Record<string, number | null>) {
    const submitStub = Sinon.stub(flight.config!.hub, 'submitCots').resolves();

    try {
        const res = await flight.fetch('/api/profile/location', {
            method,
            auth: { bearer: flight.token.admin },
            body: { longitude: 174.7, latitude: -41.3, ...fix },
        }, true);

        assert.equal(res.body.message, 'Location submitted');

        return submitStub.firstCall.args[0];
    } finally {
        submitStub.restore();
    }
}

async function track(method: 'PUT' | 'POST', fix: Record<string, number | null>) {
    return (await submit(method, fix)).cots[0].detail().track?._attributes ?? {};
}

for (const method of ['PUT', 'POST'] as const) {
    test(`${method}: api/profile/location - a null speed & bearing are not reported`, async () => {
        const attributes = await track(method, { speed: null, bearing: null });

        assert.equal(attributes.speed, undefined);
        assert.equal(attributes.course, undefined);
    });

    test(`${method}: api/profile/location - a speed of 0 & a bearing of due north are reported`, async () => {
        const attributes = await track(method, { speed: 0, bearing: 0 });

        assert.equal(attributes.speed, '0');
        assert.equal(attributes.course, '0');
    });

    test(`${method}: api/profile/location - a null altitude & accuracy are unknown`, async () => {
        const submitted = await submit(method, { altitude: null, accuracy: null, altitudeAccuracy: null });

        assert.equal(Number(submitted.cots[0].raw.event.point._attributes.hae), 9999999);
        assert.equal(submitted.selfLocation?.accuracy, null);
    });

    test(`${method}: api/profile/location - an altitude of sea level is reported`, async () => {
        const submitted = await submit(method, { altitude: 0, accuracy: 5 });

        assert.equal(Number(submitted.cots[0].raw.event.point._attributes.hae), 0);
        assert.equal(submitted.selfLocation?.accuracy, 5);
    });

    test(`${method}: api/profile/location - a null time is now`, async () => {
        const before = Date.now();
        const submitted = await submit(method, { time: null });

        assert.ok(Date.parse(submitted.cots[0].raw.event._attributes.time) >= before);
    });
}
