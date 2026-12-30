import test from 'node:test';
import assert from 'node:assert';
import Sinon from 'sinon';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('POST: api/profile/location - the accuracy of the fix is kept on the CoT', async () => {
    const submitStub = Sinon.stub(flight.config!.hub, 'submitCots').resolves();

    try {
        const res = await flight.fetch('/api/profile/location', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { longitude: 174.7, latitude: -41.3, accuracy: 5 },
        }, true);

        assert.equal(res.body.message, 'Location submitted');
        assert.equal(Number(submitStub.firstCall.args[0].cots[0].raw.event.point._attributes.ce), 5);
    } finally {
        submitStub.restore();
    }
});
