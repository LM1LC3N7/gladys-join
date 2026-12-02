// -----------------------------------------------------------------------------
// The configuration: key, recipients and allowed commands, normalized; an
// error never repeats the key.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeConfig,
  parseCommands,
  parseDevices,
  parseKey,
  pickDevices,
  sendBlocker,
} from '../src/config.js';

const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

test('the key: letters, digits, - and _ only, never repeated in an error', () => {
  assert.deepEqual(parseKey(` ${KEY} `), { value: KEY });
  assert.deepEqual(parseKey(''), { error: 'missing' });
  assert.deepEqual(parseKey(undefined), { error: 'missing' });
  for (const bad of [
    `${KEY}&deviceId=x`,
    `${KEY}\n`.repeat(2),
    'short',
    'k'.repeat(129),
    `${KEY} x`,
  ]) {
    assert.deepEqual(parseKey(bad), { error: 'invalid' }, bad);
  }
});

test('recipients: device ids, or one group alone, at most 10', () => {
  assert.deepEqual(parseDevices('abcdef01, abcdef02;abcdef01'), {
    list: ['abcdef01', 'abcdef02'],
    group: false,
  });
  assert.deepEqual(parseDevices('group.android'), { list: ['group.android'], group: true });
  assert.deepEqual(parseDevices('group.android, abcdef01'), { error: 'group_alone' });
  assert.deepEqual(parseDevices('group.nope'), { error: 'invalid' });
  assert.deepEqual(parseDevices('abc&x=1'), { error: 'invalid' });
  assert.deepEqual(parseDevices('abcdef01\u0000'), { error: 'invalid' });
  assert.deepEqual(parseDevices(''), { error: 'missing' });
  const many = Array.from({ length: 11 }, (_, i) => `abcdef${i}x`).join(',');
  assert.deepEqual(parseDevices(many), { error: 'too_many' });
});

test('allowed commands: names separated by commas, without =:=', () => {
  assert.deepEqual(parseCommands(' garage , alarm on,garage '), ['garage', 'alarm on']);
  assert.deepEqual(parseCommands(''), []);
  assert.deepEqual(parseCommands('a,,b,'), ['a', 'b']);
  assert.equal(parseCommands('a=:=b'), null);
  assert.equal(parseCommands('a\nb'), null);
  assert.equal(parseCommands('x'.repeat(101)), null);
  assert.equal(parseCommands(Array.from({ length: 21 }, (_, i) => `c${i}`).join(',')), null);
});

test('what blocks a push, and the recipients of one push', () => {
  const config = normalizeConfig({ api_key: KEY, devices: 'abcdef01,abcdef02' });
  assert.equal(sendBlocker(config), '');
  assert.deepEqual(config.commands, []);
  assert.equal(sendBlocker(normalizeConfig({ devices: 'abcdef01' })), 'key_missing');
  assert.equal(sendBlocker(normalizeConfig({ api_key: 'x', devices: 'abcdef01' })), 'key_invalid');
  assert.equal(sendBlocker(normalizeConfig({ api_key: KEY })), 'devices_missing');
  assert.equal(sendBlocker(normalizeConfig(null)), 'key_missing');
  assert.deepEqual(pickDevices(config, ''), config.devices);
  assert.deepEqual(pickDevices(config, ' abcdef02 '), { list: ['abcdef02'], group: false });
  assert.deepEqual(pickDevices(config, 'abcdef03'), { error: 'device_unknown' });
  assert.deepEqual(pickDevices(config, 42), config.devices);
  const group = normalizeConfig({ api_key: KEY, devices: 'group.phone' });
  assert.deepEqual(pickDevices(group, 'group.phone'), { list: ['group.phone'], group: true });
});
