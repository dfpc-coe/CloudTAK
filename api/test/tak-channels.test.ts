import test from 'node:test';
import assert from 'node:assert';
import { toChannels, readable, writable, readableNames, writableNames, ensureWriteChannelNames } from '../common/control/tak-channels.js';
import { ChannelDirection } from '../common/enums.js';

const channels = toChannels([
    { bitpos: 1, name: 'Channel 1', direction: 'IN', active: true },
    { bitpos: 1, name: 'Channel 1', direction: 'OUT', active: true },
    { bitpos: 2, name: 'Channel 2', direction: 'OUT', active: true },
    { bitpos: 3, name: 'Channel 3', direction: 'IN', active: true },
    { bitpos: 4, name: 'Channel 4', direction: 'IN', active: false },
    { bitpos: 4, name: 'Channel 4', direction: 'OUT', active: false },
    { bitpos: 5, name: 'Channel 5', direction: 'UNKNOWN', active: true },
]);

test('toChannels - one Channel per bitpos with its access', () => {
    assert.deepEqual(channels, [
        { bitpos: 1, name: 'Channel 1', active: true, direction: ChannelDirection.BOTH },
        { bitpos: 2, name: 'Channel 2', active: true, direction: ChannelDirection.OUT },
        { bitpos: 3, name: 'Channel 3', active: true, direction: ChannelDirection.IN },
        { bitpos: 4, name: 'Channel 4', active: false, direction: ChannelDirection.BOTH },
    ]);
});

test('readable - active channels the member receives from', () => {
    assert.deepEqual([...readable(channels)], [1, 2]);
});

test('writable - channels the member can send to', () => {
    assert.deepEqual([...writable(channels)], [1, 3, 4]);
    assert.deepEqual([...writable(channels, { active: true })], [1, 3]);
});

test('channel names - read and write membership, active or not', () => {
    assert.deepEqual([...readableNames(channels)], ['Channel 1', 'Channel 2', 'Channel 4']);
    assert.deepEqual([...writableNames(channels)], ['Channel 1', 'Channel 3', 'Channel 4']);
});

test('ensureWriteChannelNames - rejects read-only and unknown channels', () => {
    ensureWriteChannelNames(channels, ['Channel 1', 'Channel 4'], 'you are');

    assert.throws(() => ensureWriteChannelNames(channels, ['Channel 1', 'Channel 2', 'Nope'], 'you are'), {
        message: 'channels contains Channels that do not exist or that you are not able to send to: Channel 2, Nope',
    });
});
