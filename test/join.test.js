// -----------------------------------------------------------------------------
// The Join protocol (pure): texts, commands, the URL of a push (bounded), the
// meaning of each answer, the device list, and the key masked.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCommand,
  interpretAnswer,
  listPath,
  listedDevices,
  prepareText,
  prepareTitle,
  pushPath,
  retryAfterMs,
  safeText,
} from '../src/join.js';
import { MAX_LISTED, MAX_TEXT_LENGTH, MAX_URL_BYTES, RETRY_AFTER_MAX } from '../src/constants.js';

const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const devices = { list: ['dev1abcdef', 'dev2abcdef'], group: false };
const params = (path) => Object.fromEntries(new URL(path, 'https://x').searchParams);
const json = (value, status = 200, headers = {}) => ({
  status,
  headers,
  body: Buffer.from(JSON.stringify(value)),
});

test('texts: controls removed, lines kept, cut with an ellipsis in characters', () => {
  assert.equal(prepareText(' a\r\nb\u0007 '), 'a\nb');
  assert.equal(prepareText(null), '');
  assert.equal(prepareText(12), '12');
  const long = prepareText('😀'.repeat(MAX_TEXT_LENGTH + 5));
  assert.equal([...long].length, MAX_TEXT_LENGTH);
  assert.ok(long.endsWith('…'));
  assert.equal(prepareTitle(''), 'Gladys');
  assert.equal(prepareTitle(' a\nb '), 'a b');
  assert.equal([...prepareTitle('x'.repeat(300))].length, 100);
});

test('commands: the name before =:= must be allowed, exactly', () => {
  assert.deepEqual(checkCommand('garage=:=open', ['garage']), { text: 'garage=:=open' });
  assert.deepEqual(checkCommand(' garage ', ['garage']), { text: 'garage' });
  assert.deepEqual(checkCommand('garage =:= open', ['garage']), { error: 'command_not_allowed' });
  assert.deepEqual(checkCommand('garage =:=x', ['garage']), { error: 'command_not_allowed' });
  assert.deepEqual(checkCommand('alarm on=:=x', ['alarm on']), { text: 'alarm on=:=x' });
  // A blank or invisible character is refused, never trimmed: the text sent is the one checked.
  for (const c of ['\u00a0', '\u2028', '\ufeff', '\u0085', '\u200b', '\u202e', '\u3000']) {
    assert.deepEqual(checkCommand(`garage${c}=:=x`, ['garage']), { error: 'command_invalid' }, c);
    assert.deepEqual(checkCommand(`garage=:=x${c}y`, ['garage']), { error: 'command_invalid' }, c);
  }
  assert.deepEqual(checkCommand('garagex', ['garage']), { error: 'command_not_allowed' });
  assert.deepEqual(checkCommand('GARAGE', ['garage']), { error: 'command_not_allowed' });
  assert.deepEqual(checkCommand('=:=garage', ['garage']), { error: 'command_not_allowed' });
  assert.deepEqual(checkCommand('garage', []), { error: 'no_commands' });
  assert.deepEqual(checkCommand('garage', null), { error: 'no_commands' });
  assert.deepEqual(checkCommand(' ', ['garage']), { error: 'command_empty' });
  assert.deepEqual(checkCommand('garage=:=\u0000', ['garage']), { error: 'command_invalid' });
  assert.deepEqual(checkCommand(`garage=:=${'é'.repeat(491)}`, ['garage']).text.length, 500);
  assert.deepEqual(checkCommand(`garage=:=${'é'.repeat(492)}`, ['garage']), {
    error: 'command_too_long',
  });
});

test('the URL of a push: deviceIds for several, deviceId for one or a group', () => {
  assert.deepEqual(params(pushPath({ key: KEY, devices, title: 'T', text: 'a&b=c' })), {
    apikey: KEY,
    deviceIds: 'dev1abcdef,dev2abcdef',
    title: 'T',
    text: 'a&b=c',
  });
  assert.deepEqual(
    params(pushPath({ key: KEY, devices: { list: ['group.all'], group: true }, text: 'cmd' })),
    { apikey: KEY, deviceId: 'group.all', text: 'cmd' },
  );
  assert.deepEqual(params(listPath(KEY)), { apikey: KEY });
});

test('a notification too long for the URL is cut to fit; a command is refused', () => {
  const text = prepareText('😀'.repeat(MAX_TEXT_LENGTH));
  const path = pushPath({ key: KEY, devices, title: 'T', text });
  assert.ok(Buffer.byteLength(path) <= MAX_URL_BYTES);
  assert.ok(Buffer.byteLength(path) > MAX_URL_BYTES - 40, 'the longest that fits');
  assert.ok(params(path).text.endsWith('…'));
  const short = pushPath({ key: KEY, devices, title: 'T', text: 'hello' });
  assert.equal(params(short).text, 'hello');
  assert.equal(pushPath({ key: KEY, devices, text: '😀'.repeat(MAX_TEXT_LENGTH) }), null);
});

test('answers: ok, refused key, other refusal, pause, redirect, HTTP, unreadable', () => {
  const at = { wallNow: Date.UTC(2026, 0, 1), key: KEY };
  assert.equal(interpretAnswer(json({ success: true }), at).kind, 'ok');
  assert.deepEqual(
    interpretAnswer(json({ success: false, errorMessage: 'User Not Authenticated' }), at),
    { kind: 'key_refused' },
  );
  assert.deepEqual(
    interpretAnswer(json({ success: false, userAuthError: true, errorMessage: 'x' }), at),
    { kind: 'refused', message: 'x' },
  );
  assert.equal(interpretAnswer(json({ success: false, userAuthError: true }), at).kind, 'refused');
  assert.deepEqual(
    interpretAnswer(
      json({ success: false, userAuthError: true, errorMessage: 'User Not Authenticated' }),
      at,
    ),
    { kind: 'key_refused' },
  );
  assert.deepEqual(interpretAnswer(json({ success: false, errorMessage: `x ${KEY} y` }), at), {
    kind: 'refused',
    message: 'x *** y',
  });
  assert.deepEqual(interpretAnswer(json({}, 429, { 'retry-after': '120' }), at), {
    kind: 'pause',
    retryAfter: 120_000,
  });
  assert.equal(interpretAnswer(json({}, 502), at).kind, 'pause');
  assert.deepEqual(interpretAnswer(json({}, 301), at), { kind: 'redirect', status: 301 });
  assert.deepEqual(
    interpretAnswer(json({ success: false, errorMessage: 'User Not Authenticated' }, 401), at),
    {
      kind: 'http',
      status: 401,
    },
  );
  assert.equal(
    interpretAnswer({ status: 200, body: Buffer.from('<html>') }, at).kind,
    'unconfirmed',
  );
  assert.equal(interpretAnswer(json({ success: 'yes' }), at).kind, 'unconfirmed');
  assert.equal(interpretAnswer(json(null), at).kind, 'unconfirmed');
});

test('Retry-After: seconds or a date, capped, unreadable ignored', () => {
  const now = Date.UTC(2026, 0, 1);
  assert.equal(retryAfterMs('30', now), 30_000);
  assert.equal(retryAfterMs(new Date(now + 90_000).toUTCString(), now), 90_000);
  assert.equal(retryAfterMs('999999999', now), RETRY_AFTER_MAX);
  assert.equal(retryAfterMs('soon', now), undefined);
  assert.equal(retryAfterMs('0', now), undefined);
  assert.equal(retryAfterMs(undefined, now), undefined);
});

test('safe texts: one line, bounded, key masked', () => {
  assert.equal(safeText(`a\n${KEY}\tb`, KEY), 'a *** b');
  assert.equal([...safeText('x'.repeat(1000), KEY)].length, 160);
  assert.equal(safeText(undefined, KEY), '');
  const odd = 'k é/+=&';
  assert.equal(safeText(`a ${encodeURIComponent(odd)} b ${odd}`, odd), 'a *** b ***');
});

test('the device list: ids checked, names cleaned, at most 20, nothing else kept', () => {
  const records = Array.from({ length: 30 }, (_, i) => ({
    deviceId: `id${i}abcdef`,
    deviceName: `n${i}`,
    userAccount: 'me@example.com',
    regId: 'secret-reg',
  }));
  const out = listedDevices({
    records: [{ deviceId: '../x' }, { deviceName: 'no id' }, ...records],
  });
  assert.equal(out.devices.length, MAX_LISTED);
  assert.equal(out.more, true);
  assert.deepEqual(out.devices[0], { id: 'id0abcdef', name: 'n0' });
  assert.ok(!JSON.stringify(out).includes('example') && !JSON.stringify(out).includes('reg'));
  assert.deepEqual(listedDevices({}), { devices: [], more: false });
  assert.deepEqual(listedDevices({ records: [{ deviceId: 'abcdefgh' }] }).devices, [
    { id: 'abcdefgh', name: '?' },
  ]);
});
