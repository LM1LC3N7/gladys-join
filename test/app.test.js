// -----------------------------------------------------------------------------
// The integration on the SDK's fake Gladys, a virtual clock and a fake
// transport: notifications and commands (recipients and commands fixed by the
// configuration), the key refused by Join (kept, never tried again by a scene,
// a new key always tried), the queue, the pause, the configuration retried,
// /data, the stop, and the key nowhere.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  CONFIG,
  DEV1,
  DEV2,
  KEY,
  OTHER_KEY,
  answer,
  drive,
  fakeTransport,
  makeApp,
  notReached,
  ok,
  refusedKey,
  sentNoAnswer,
  within,
} from './helpers/app.js';
import { createMemoryStore } from '../src/store.js';
import { settle, testClock } from './kit/index.mjs';
import {
  API_HOST,
  PAUSE_MIN,
  QUEUE_MAX,
  RETRY_AFTER_MAX,
  SCENE_DEADLINE,
  SEND_GAP,
} from '../src/constants.js';

async function connected(options) {
  const ctx = makeApp(options);
  await within(ctx.gladys.connect());
  return ctx;
}

const notify = (fake, fields) => fake.sceneAction('send_notification', fields);
const command = (fake, fields) => fake.sceneAction('send_command', fields);
const SALT = '00112233445566778899aabbccddeeff';
const markOf = (salt, label, key) =>
  createHmac('sha256', salt).update(`${label}:${key}`).digest()[0];

test('ready: the status counts recipients and commands, the key is nowhere', async () => {
  const { fake, lines, app } = await connected();
  assert.equal(fake.connectionStatus.connected, true);
  assert.match(fake.connectionStatus.message.en, /2 recipients, 2 Tasker commands allowed/);
  assert.equal(app.endpoint.host, API_HOST);
  assert.ok(!JSON.stringify([fake.connectionStatuses, lines]).includes(KEY));
});

test('a notification: key, recipients, title and text in the URL of one GET', async () => {
  const { fake, transport } = await connected();
  assert.deepEqual(await within(notify(fake, { title: 'Door', text: 'Opened é & ?' })), {
    success: true,
  });
  assert.equal(transport.calls.length, 1);
  assert.match(transport.calls[0].target.path, /^\/_ah\/api\/messaging\/v1\/sendPush\?/);
  assert.deepEqual(transport.params[0], {
    apikey: KEY,
    deviceIds: `${DEV1},${DEV2}`,
    title: 'Door',
    text: 'Opened é & ?',
  });
});

test('a notification always has a title (never taken for a Tasker command)', async () => {
  const { fake, transport } = await connected();
  await within(notify(fake, { text: 'garage=:=open' }));
  assert.equal(transport.params[0].title, 'Gladys');
});

test('one recipient: only one of the configuration, else nothing sent', async () => {
  const { fake, transport, clock } = await connected();
  await within(notify(fake, { text: 'a', device: DEV2 }));
  assert.equal(transport.params[0].deviceId, DEV2);
  assert.equal(transport.params[0].deviceIds, undefined);
  await clock.advance(SEND_GAP);
  const ack = await within(notify(fake, { text: 'a', device: 'aaaaaaaaaaaaaaaa' }));
  assert.match(ack.error, /Nothing sent: this device is not one of the recipients/);
  assert.equal(transport.calls.length, 1);
});

test('a group is sent alone as deviceId', async () => {
  const { fake, transport } = await connected({
    config: { ...CONFIG, devices: 'group.android' },
  });
  await within(notify(fake, { text: 'a' }));
  assert.equal(transport.params[0].deviceId, 'group.android');
});

test('empty text, missing key or recipients: nothing sent, the reason given', async () => {
  const { fake, transport } = await connected({ config: { devices: DEV1 } });
  assert.equal(fake.connectionStatus.connected, false);
  assert.match(fake.connectionStatus.message.en, /Paste your Join API key/);
  assert.match((await within(notify(fake, { text: 'a' }))).error, /Nothing sent/);
  await within(fake.configUpdated({ api_key: KEY }));
  assert.match(fake.connectionStatus.message.en, /Type the recipients/);
  await within(fake.configUpdated(CONFIG));
  assert.match((await within(notify(fake, { text: '  \u0001 ' }))).error, /text is empty/);
  assert.equal(transport.calls.length, 0);
});

test('a Tasker command: only an allowed name leaves, as text without title', async () => {
  const { fake, transport, clock } = await connected();
  assert.match(
    (await within(command(fake, { command: 'unlock=:=front' }))).error,
    /not in the list of allowed commands/,
  );
  assert.match(
    (await within(command(fake, { command: 'Garage=:=open' }))).error,
    /not in the list/,
    'case included',
  );
  assert.equal(transport.calls.length, 0);
  assert.deepEqual(await within(command(fake, { command: 'garage=:=close' })), { success: true });
  await clock.advance(SEND_GAP);
  assert.deepEqual(await within(command(fake, { command: 'alarm', device: DEV1 })), {
    success: true,
  });
  assert.deepEqual(transport.params, [
    { apikey: KEY, deviceIds: `${DEV1},${DEV2}`, text: 'garage=:=close' },
    { apikey: KEY, deviceId: DEV1, text: 'alarm' },
  ]);
});

test('commands: none allowed, list unreadable, too long or with a control: refused', async () => {
  const { fake, transport } = await connected({ config: { ...CONFIG, allowed_commands: '' } });
  assert.match(
    (await within(command(fake, { command: 'garage' }))).error,
    /no Tasker command is allowed/,
  );
  await within(fake.configUpdated({ ...CONFIG, allowed_commands: 'a=:=b' }));
  assert.match(fake.connectionStatus.message.en, /allowed commands unreadable/);
  assert.match((await within(command(fake, { command: 'a' }))).error, /cannot be read/);
  await within(fake.configUpdated(CONFIG));
  assert.match(
    (await within(command(fake, { command: `garage=:=${'x'.repeat(500)}` }))).error,
    /longer than 500/,
  );
  assert.match(
    (await within(command(fake, { command: 'garage=:=a\nb' }))).error,
    /control character/,
  );
  assert.equal(transport.calls.length, 0);
});

test('a key refused by Join: kept, no scene tries it again, the button does', async () => {
  const store = createMemoryStore();
  const { fake, transport, clock, lines } = await connected({ store });
  transport.answers.push(refusedKey());
  assert.match((await within(notify(fake, { text: 'a' }))).error, /Join refused the API key/);
  assert.equal(fake.connectionStatus.connected, false);
  assert.match(fake.connectionStatus.message.en, /refused the API key/);
  await clock.advance(SEND_GAP);
  assert.match((await within(notify(fake, { text: 'b' }))).error, /refused the API key/);
  assert.match((await within(command(fake, { command: 'garage' }))).error, /refused/);
  assert.equal(transport.calls.length, 1, 'no automatic try');
  // /data holds two marks of the key, never the key.
  await settle();
  assert.ok(Number.isInteger(store.data.refusedA) && Number.isInteger(store.data.refusedB));
  assert.ok(!JSON.stringify([store.data, lines, fake.connectionStatuses]).includes(KEY));
  // The test button tries again; its success lifts the refusal.
  const button = await within(drive(clock, fake.action('test_notification', {})));
  assert.match(button.data.message.en, /accepted by Join/);
  assert.equal(transport.calls.length, 2);
  assert.equal(fake.connectionStatus.connected, true);
  await settle();
  assert.equal(store.data.refusedA, null);
  await clock.advance(SEND_GAP);
  assert.deepEqual(await within(notify(fake, { text: 'c' })), { success: true });
});

test('a new key is always tried, even when its marks match the refused one', async () => {
  // A fixed salt and a key whose two marks coincide with those of KEY.
  const a = markOf(SALT, 'a', KEY);
  const b = markOf(SALT, 'b', KEY);
  let twin;
  for (let i = 0; i < 2_000_000 && !twin; i += 1) {
    const candidate = `twin${String(i).padStart(12, '0')}`;
    if (markOf(SALT, 'a', candidate) === a && markOf(SALT, 'b', candidate) === b) twin = candidate;
  }
  assert.ok(twin, 'a key with the same marks');
  const store = createMemoryStore({ salt: SALT });
  const { fake, transport, clock } = await connected({ store });
  transport.answers.push(refusedKey());
  await within(notify(fake, { text: 'a' }));
  await settle();
  assert.deepEqual([store.data.refusedA, store.data.refusedB], [a, b]);
  await within(fake.configUpdated({ ...CONFIG, api_key: twin }));
  await clock.advance(SEND_GAP);
  assert.deepEqual(await within(notify(fake, { text: 'b' })), { success: true });
  assert.equal(transport.params[1].apikey, twin);
});

test('a late refusal of an old key changes nothing for the new one', async () => {
  const store = createMemoryStore({ salt: SALT });
  const { fake, transport, clock } = await connected({ store });
  let release;
  transport.answers.push(async () => {
    await new Promise((resolve) => (release = resolve));
    return refusedKey();
  });
  const late = notify(fake, { text: 'a' });
  await settle();
  await within(fake.configUpdated({ ...CONFIG, api_key: OTHER_KEY }));
  release();
  await within(late);
  await settle();
  assert.equal(store.data.refusedA ?? null, null, 'no mark of the old key');
  await clock.advance(SEND_GAP);
  assert.deepEqual(await within(notify(fake, { text: 'b' })), { success: true });
  assert.equal(transport.params[1].apikey, OTHER_KEY);
});

test('after a restart: the refused key stays refused, another key is tried', async () => {
  const marks = { salt: SALT, refusedA: markOf(SALT, 'a', KEY), refusedB: markOf(SALT, 'b', KEY) };
  const same = await connected({ store: createMemoryStore(marks) });
  assert.match(same.fake.connectionStatus.message.en, /refused the API key/);
  assert.match((await within(notify(same.fake, { text: 'a' }))).error, /refused/);
  assert.equal(same.transport.calls.length, 0);

  // Only one mark in common: another key, tried; the old marks are dropped.
  let half;
  for (let i = 0; !half; i += 1) {
    const candidate = `half${String(i).padStart(12, '0')}`;
    if (
      markOf(SALT, 'a', candidate) === marks.refusedA &&
      markOf(SALT, 'b', candidate) !== marks.refusedB
    ) {
      half = candidate;
    }
  }
  const store = createMemoryStore(marks);
  const other = await connected({ store, config: { ...CONFIG, api_key: half } });
  assert.equal(other.fake.connectionStatus.connected, true);
  assert.deepEqual(await within(notify(other.fake, { text: 'a' })), { success: true });
  await settle();
  assert.equal(store.data.refusedA, null);
});

test('HTTP 401/403 or another error of Join is never a refused key', async () => {
  const { fake, transport, clock } = await connected();
  transport.answers.push(answer({ error: 'x' }, 401), answer({ error: 'x' }, 403));
  assert.match((await within(notify(fake, { text: 'a' }))).error, /HTTP 401/);
  await clock.advance(SEND_GAP);
  assert.match((await within(notify(fake, { text: 'b' }))).error, /HTTP 403/);
  transport.answers.push(
    answer({ success: false, errorMessage: `No device ${KEY}\n found`, userAuthError: false }),
  );
  await clock.advance(SEND_GAP);
  const ack = await within(notify(fake, { text: 'c' }));
  assert.match(ack.error, /Join refused the push \("No device \*\*\* found"\)/);
  assert.ok(!ack.error.includes(KEY));
  await clock.advance(SEND_GAP);
  assert.deepEqual(await within(notify(fake, { text: 'd' })), { success: true });
  assert.equal(transport.calls.length, 4);
});

test('sent without a readable answer: "sent, without confirmation", never sent again', async () => {
  const { fake, transport, clock } = await connected();
  transport.answers.push(sentNoAnswer());
  assert.match((await within(notify(fake, { text: 'a' }))).error, /sent, without confirmation/);
  transport.answers.push(answer('not json'));
  await clock.advance(SEND_GAP);
  assert.match((await within(notify(fake, { text: 'b' }))).error, /without confirmation/);
  transport.answers.push(notReached());
  await clock.advance(SEND_GAP);
  assert.match((await within(notify(fake, { text: 'c' }))).error, /Nothing sent: Join cannot/);
  transport.answers.push(answer({ success: true }, 302, { location: 'https://evil' }));
  await clock.advance(SEND_GAP);
  assert.match((await within(notify(fake, { text: 'd' }))).error, /never followed/);
  await clock.advance(SEND_GAP * 5);
  assert.equal(transport.calls.length, 4);
});

test('429/5xx: every request paused, doubled, Retry-After capped, kept in /data', async () => {
  const store = createMemoryStore();
  const { fake, transport, clock, app } = await connected({ store });
  transport.answers.push(answer({}, 503));
  assert.match((await within(notify(fake, { text: 'a' }))).error, /HTTP 503.*paused for 1 min/);
  assert.match(fake.connectionStatus.message.en, /slow down/);
  assert.match((await within(notify(fake, { text: 'b' }))).error, /slow down/);
  const button = await within(fake.action('test_notification', {}));
  assert.match(button.data.message.en, /slow down/);
  assert.match((await within(fake.action('list_devices', {}))).data.message.en, /slow down/);
  assert.equal(transport.calls.length, 1);
  await clock.advance(PAUSE_MIN);
  transport.answers.push(answer({}, 429, { 'retry-after': String(99 * 3600) }));
  assert.match((await within(notify(fake, { text: 'c' }))).error, /HTTP 429/);
  await settle();
  const wallLeft = store.data.pauseUntil - clock.now();
  assert.ok(wallLeft > RETRY_AFTER_MAX - 1000 && wallLeft <= RETRY_AFTER_MAX, String(wallLeft));
  assert.equal(app.pauseLevel, 2);
  // A restart keeps the pause; one further than 6 h is not ours.
  const again = await connected({
    store: createMemoryStore(store.data),
    clock: testClock({ start: clock.now() }),
  });
  assert.match((await within(notify(again.fake, { text: 'd' }))).error, /slow down/);
  assert.equal(again.transport.calls.length, 0);
  const far = await connected({
    store: createMemoryStore({ pauseUntil: Date.UTC(2026, 0, 2), pauseLevel: 1 }),
  });
  assert.deepEqual(await within(notify(far.fake, { text: 'e' })), { success: true });
});

test('one request at a time, a second apart, at most 10 waiting, each dropped past 15 s', async () => {
  const { fake, transport, clock } = await connected();
  let release;
  transport.answers.push(() => new Promise((resolve) => (release = () => resolve(ok()))));
  const acks = [];
  for (let i = 0; i < QUEUE_MAX + 2; i += 1) acks.push(notify(fake, { text: `m${i}` }));
  await settle();
  assert.equal(transport.calls.length, 1);
  // One in flight + QUEUE_MAX waiting: the last one is refused at once.
  assert.match((await within(acks.at(-1))).error, /too many pushes are waiting/);
  await clock.advance(SCENE_DEADLINE + 1);
  release();
  const results = await within(Promise.all(acks.slice(0, -1)));
  assert.deepEqual(results[0], { success: true });
  for (const r of results.slice(1)) assert.match(r.error, /waited too long/);
  assert.equal(transport.calls.length, 1);
  // Two quick pushes: the second leaves SEND_GAP after the first.
  await clock.advance(SEND_GAP);
  const first = notify(fake, { text: 'x' });
  const second = notify(fake, { text: 'y' });
  await settle();
  assert.equal(transport.calls.length, 2);
  await clock.advance(SEND_GAP - 10);
  assert.equal(transport.calls.length, 2);
  await clock.advance(20);
  assert.equal(transport.calls.length, 3);
  await within(Promise.all([first, second]));
});

test('a scene on 5 targets with a slow Join: all 5 sent within the deadline', async () => {
  const { fake, transport, clock } = await connected();
  transport.answers.push(
    ...Array.from(
      { length: 5 },
      () => () => new Promise((r) => clock.timers.setTimeout(() => r(ok()), 900)),
    ),
  );
  const acks = [DEV1, DEV2, DEV1, DEV2, DEV1].map((device, i) =>
    notify(fake, { text: `t${i}`, device }),
  );
  const results = await drive(clock, Promise.all(acks));
  for (const r of results) assert.deepEqual(r, { success: true });
  assert.equal(transport.calls.length, 5);
});

test('the device list: names and ids, never the account; its refusal is not kept', async () => {
  const { fake, transport, clock } = await connected({ config: { api_key: KEY } });
  transport.answers.push(
    answer({
      success: true,
      records: [
        { deviceId: DEV1, deviceName: 'Pixel\n8', userAccount: 'me@example.com', deviceType: 1 },
        { deviceId: 'bad id!', deviceName: 'x' },
      ],
    }),
  );
  const listed = await within(fake.action('list_devices', {}));
  assert.equal(listed.data.message.en.includes(`Pixel 8: ${DEV1}`), true, listed.data.message.en);
  assert.ok(!JSON.stringify(listed).includes('example.com'));
  assert.match(
    transport.calls[0].target.path,
    /^\/_ah\/api\/registration\/v1\/listDevices\?apikey=/,
  );
  // "User Not Authenticated" on the list: shown, but scenes still send.
  await within(fake.configUpdated(CONFIG));
  transport.answers.push(refusedKey());
  await clock.advance(SEND_GAP);
  assert.match((await within(fake.action('list_devices', {}))).data.message.en, /refused/);
  assert.equal(fake.connectionStatus.connected, true);
  await clock.advance(SEND_GAP);
  assert.deepEqual(await within(notify(fake, { text: 'a' })), { success: true });
});

test('getConfig failing in `connected`: status says so, retried, then started', async () => {
  const ctx = makeApp();
  // The first call is the SDK's own resync; the second is the integration's.
  let calls = 0;
  const original = ctx.gladys.getConfig.bind(ctx.gladys);
  ctx.gladys.getConfig = async () => {
    calls += 1;
    if (calls === 2) throw Object.assign(new Error('down'), { status: 503 });
    return original();
  };
  await within(ctx.gladys.connect());
  assert.equal(ctx.fake.connectionStatus.connected, false);
  assert.match(ctx.fake.connectionStatus.message.en, /could not be read/);
  assert.match((await within(notify(ctx.fake, { text: 'a' }))).error, /not read yet/);
  await ctx.clock.advance(5000);
  await settle();
  assert.equal(ctx.fake.connectionStatus.connected, true);
  assert.deepEqual(await within(notify(ctx.fake, { text: 'a' })), { success: true });
});

test('/data unreadable is never overwritten; a failing save never blocks a push', async () => {
  const store = createMemoryStore({ pauseLevel: 1 });
  store.broken = true;
  const { fake, transport, lines } = await connected({ store });
  transport.answers.push(answer({}, 500));
  await within(notify(fake, { text: 'a' }));
  await settle();
  assert.equal(store.saves, 0);
  assert.ok(lines.some((l) => l.includes('unreadable')));
  const failing = createMemoryStore();
  failing.failSave = true;
  const other = await connected({ store: failing });
  other.transport.answers.push(refusedKey());
  assert.match((await within(notify(other.fake, { text: 'a' }))).error, /refused/);
  await settle();
  assert.ok(other.lines.some((l) => l.includes('not written')));
});

test('a configuration saved while a push waits: the push uses the new one', async () => {
  const { fake, transport, clock } = await connected();
  await within(notify(fake, { text: 'a' }));
  const waiting = notify(fake, { text: 'b', device: DEV2 });
  await settle();
  await within(fake.configUpdated({ ...CONFIG, devices: DEV1 }));
  await clock.advance(SEND_GAP);
  assert.match((await within(waiting)).error, /not one of the recipients/);
  await within(fake.configUpdated({ ...CONFIG, api_key: OTHER_KEY }));
  await clock.advance(SEND_GAP);
  await within(notify(fake, { text: 'c' }));
  assert.equal(transport.params.at(-1).apikey, OTHER_KEY);
});

test('stop: waiting pushes dropped, nothing armed after, even by a late 503', async () => {
  const store = createMemoryStore();
  const { fake, transport, clock, app } = await connected({ store });
  let release;
  transport.answers.push(
    () => new Promise((resolve) => (release = () => resolve(answer({}, 503)))),
  );
  const inFlight = notify(fake, { text: 'a' });
  const waiting = notify(fake, { text: 'b' });
  await settle();
  app.stop();
  assert.match((await within(waiting)).error, /stopping/);
  release();
  assert.match((await within(inFlight)).error, /HTTP 503/);
  await settle();
  assert.equal(clock.pending, 0);
  await clock.advance(SEND_GAP * 3);
  assert.equal(transport.calls.length, 1);
  assert.equal(store.data.pauseLevel ?? 0, 0, 'no write after stop');
});

test('a 503 while pushes wait: they are refused, never sent during the pause', async () => {
  const { fake, transport } = await connected();
  let release;
  transport.answers.push(
    () => new Promise((resolve) => (release = () => resolve(answer({}, 503)))),
  );
  const first = notify(fake, { text: 'a' });
  const second = notify(fake, { text: 'b' });
  await settle();
  release();
  assert.match((await within(first)).error, /HTTP 503/);
  assert.match((await within(second)).error, /slow down/);
  assert.equal(transport.calls.length, 1);
});

test('the key is never in a log, a status, /data nor an error, whatever happens', async () => {
  const store = createMemoryStore();
  const transport = fakeTransport();
  const { fake, clock, lines } = await connected({ store, transport });
  const seen = [];
  transport.answers.push(
    refusedKey(),
    sentNoAnswer(),
    answer({}, 500),
    answer({ success: false, errorMessage: `bad ${KEY}` }),
  );
  seen.push(await within(notify(fake, { text: 'a' })));
  seen.push(await within(drive(clock, fake.action('test_notification', {}))));
  await clock.advance(SEND_GAP);
  seen.push(await within(drive(clock, fake.action('test_notification', {}))));
  await clock.advance(PAUSE_MIN * 2);
  seen.push(await within(drive(clock, fake.action('test_notification', {}))));
  await settle();
  const all = JSON.stringify([seen, lines, fake.connectionStatuses, store.data]);
  assert.ok(!all.includes(KEY), all);
  assert.ok(!all.includes('apikey'));
});
