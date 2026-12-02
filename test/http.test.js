// -----------------------------------------------------------------------------
// The transport on REAL sockets (127.0.0.1, a local CA standing for the public
// ones): the key-holding path written only on a verified certificate, bounded
// answers, a deadline, no redirect followed, errors without the URL; then the
// whole app against a fake Join API in HTTPS.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { JoinApp } from '../src/app.js';
import { CODES, getJson } from '../src/http.js';
import { createMemoryStore } from '../src/store.js';
import { SEND_PATH } from '../src/constants.js';
import { blackhole, certs, httpsServer, impostorServer, refusePort, reply } from './kit/index.mjs';
import { CONFIG, KEY, within } from './helpers/app.js';

const PATH = `${SEND_PATH}?apikey=${KEY}&deviceId=group.all&text=hi`;
const TLS = { ca: certs.device.cert, servername: 'device' };
const target = (port, extra = {}) => ({ host: '127.0.0.1', port, path: PATH, tls: TLS, ...extra });
const options = (extra = {}) => ({ timeout: 3000, maxBytes: 16 * 1024, ...extra });
const ROUTES = { [`GET ${SEND_PATH}`]: () => ({ success: true }) };
const noKey = (err) => !String(err?.message).includes(KEY) && !String(err?.stack).includes(KEY);

test('verified certificate: one GET with the query, the answer read', async (t) => {
  const srv = await httpsServer({ routes: ROUTES });
  t.after(() => srv.close());
  let sent = 0;
  const answer = await within(getJson(target(srv.port), options({ onSent: () => (sent += 1) })));
  assert.equal(answer.status, 200);
  assert.deepEqual(JSON.parse(answer.body), { success: true });
  assert.equal(sent, 1);
  const [request] = srv.requests;
  assert.equal(request.method, 'GET');
  assert.equal(request.url, PATH);
  assert.match(
    request.headers['user-agent'],
    /^gladys-join\/\d+\.\d+\.\d+ \(\+https:\/\/github\.com\/LM1LC3N7\/gladys-join\)$/,
  );
});

test('another certificate: refused before the path is written, nothing sent', async (t) => {
  const srv = await httpsServer({ routes: ROUTES, cert: certs.impostor });
  t.after(() => srv.close());
  await assert.rejects(
    within(getJson(target(srv.port), options())),
    (err) => err.code === CODES.CERTIFICATE && err.notSent === true && noKey(err),
  );
  // Even if a test option tried to weaken it.
  await assert.rejects(
    within(getJson(target(srv.port, { tls: { ...TLS, rejectUnauthorized: false } }), options())),
    (err) => err.code === CODES.CERTIFICATE,
  );
  assert.equal(srv.requests.length, 0);
});

test('an impostor that answers first never gets the path', async (t) => {
  const srv = await impostorServer();
  t.after(() => srv.close());
  await assert.rejects(within(getJson(target(srv.port), options())), (err) => err.notSent === true);
  assert.equal(srv.received ?? 0, 0);
});

test('bounded: a large answer is cut, a silent server times out, a closed port fails', async (t) => {
  const big = await httpsServer({ routes: ROUTES, bigBody: 64 * 1024 });
  t.after(() => big.close());
  await assert.rejects(
    within(getJson(target(big.port), options())),
    (err) => err.code === CODES.TOO_LARGE && noKey(err),
  );
  const hole = await blackhole();
  t.after(() => hole.close());
  await assert.rejects(
    within(getJson(target(hole.port), options({ timeout: 300 }))),
    (err) => err.code === CODES.TIMEOUT && err.notSent === true && noKey(err),
  );
  const silent = await httpsServer({ routes: { [`GET ${SEND_PATH}`]: 'silent' } });
  t.after(() => silent.close());
  await assert.rejects(
    within(getJson(target(silent.port), options({ timeout: 500 }))),
    (err) => err.code === CODES.TIMEOUT && err.notSent === false,
  );
  const port = await refusePort();
  await assert.rejects(
    within(getJson(target(port), options())),
    (err) => err.code === CODES.UNREACHABLE && err.notSent === true && noKey(err),
  );
});

test('a redirect is returned, never followed', async (t) => {
  const srv = await httpsServer({
    routes: { [`GET ${SEND_PATH}`]: () => reply(302, '', { location: '/elsewhere' }) },
  });
  t.after(() => srv.close());
  const answer = await within(getJson(target(srv.port), options()));
  assert.equal(answer.status, 302);
  assert.equal(srv.requests.length, 1);
});

test('the app against a fake Join API: push, refused key, list', async (t) => {
  let auth = true;
  const srv = await httpsServer({
    routes: {
      [`GET ${SEND_PATH}`]: (req) =>
        auth && req.query.apikey === KEY
          ? { success: true }
          : { success: false, errorMessage: 'User Not Authenticated', userAuthError: false },
      'GET /_ah/api/registration/v1/listDevices': () => ({
        success: true,
        records: [{ deviceId: 'bd76a9c03b5b4f98aa8bb335aff728f1', deviceName: 'Phone' }],
      }),
    },
  });
  t.after(() => srv.close());
  const gladys = createFakeGladys({ selector: 'join', config: CONFIG });
  const app = new JoinApp({
    gladys,
    store: createMemoryStore(),
    endpoint: { host: '127.0.0.1', port: srv.port, tls: TLS },
  });
  t.after(() => app.stop());
  gladys.onSceneAction('send_notification', (f) => app.sceneNotify(f));
  gladys.onAction('list_devices', () => app.listDevices());
  gladys.on('connected', () => app.onConnected());
  await within(gladys.connect());
  await within(new Promise((r) => setTimeout(r, 50)));
  assert.deepEqual(await within(gladys.fake.sceneAction('send_notification', { text: 'hi' })), {
    success: true,
  });
  assert.equal(srv.requests[0].query.text, 'hi');
  auth = false;
  await new Promise((r) => setTimeout(r, 1100));
  assert.match(
    (await within(gladys.fake.sceneAction('send_notification', { text: 'b' }))).error,
    /refused the API key/,
  );
  await new Promise((r) => setTimeout(r, 1100));
  const listed = await within(gladys.fake.action('list_devices', {}));
  assert.match(listed.data.message.en, /Phone: bd76a9c03b5b4f98aa8bb335aff728f1/);
  assert.equal(srv.requests.length, 3);
});
