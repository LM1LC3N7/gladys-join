// A JoinApp on the SDK's fake Gladys, a memory /data, a virtual clock and a
// fake transport (each call records the request, then answers what the test
// queued).

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createLogger } from '@gladysassistant/integration-sdk';
import { JoinApp } from '../../src/app.js';
import { registerHandlers } from '../../src/handlers.js';
import { CODES, JoinError } from '../../src/http.js';
import { createMemoryStore } from '../../src/store.js';
import { testClock } from '../kit/index.mjs';

export const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
export const OTHER_KEY = 'ffeeddccbbaa99887766554433221100';
export const DEV1 = 'bd76a9c03b5b4f98aa8bb335aff728f1';
export const DEV2 = 'c3cbc0cf5eb84244a8cc3e10f5da1213';
export const CONFIG = {
  api_key: KEY,
  devices: `${DEV1}, ${DEV2}`,
  allowed_commands: 'garage, alarm',
};

const json = (value, status = 200, headers = {}) => ({
  status,
  headers,
  body: Buffer.from(JSON.stringify(value)),
});
export const ok = () => json({ success: true });
export const refusedKey = () =>
  json({ success: false, errorMessage: 'User Not Authenticated', userAuthError: false });
export const answer = json;

/** A fake transport: `answers` is a list of answers, errors, or functions. */
export function fakeTransport() {
  const t = {
    calls: [],
    answers: [],
    /** The parameters of each request, decoded. */
    get params() {
      return t.calls.map((c) =>
        Object.fromEntries(new URL(c.target.path, 'https://x').searchParams),
      );
    },
    async request(target, options) {
      const call = { target, options };
      t.calls.push(call);
      const next = t.answers.length ? t.answers.shift() : ok();
      const value = typeof next === 'function' ? await next(call) : next;
      if (value instanceof Error) throw value;
      return value;
    },
  };
  return t;
}

export const sentNoAnswer = () => new JoinError(CODES.TIMEOUT, 'No answer', { notSent: false });
export const notReached = () => new JoinError(CODES.UNREACHABLE, 'ECONNREFUSED', { notSent: true });

export function makeApp({
  config = CONFIG,
  store = createMemoryStore(),
  clock = testClock(),
  transport = fakeTransport(),
} = {}) {
  const gladys = createFakeGladys({ selector: 'join', config });
  const lines = [];
  const logger = createLogger({ level: 'silent' });
  for (const level of ['debug', 'info', 'warn', 'error']) {
    logger[level] = (...args) => lines.push(`${level} ${args.map(String).join(' ')}`);
  }
  const app = new JoinApp({
    gladys,
    logger,
    store,
    now: clock.now,
    monotonic: clock.monotonic,
    timers: clock.timers,
    request: transport.request,
  });
  registerHandlers(gladys, app, logger);
  return { app, gladys, fake: gladys.fake, store, clock, transport, lines };
}

/** Rejects past `ms` of real time: a test fails, never hangs. */
export function within(promise, ms = 5000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`not settled within ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Advances the virtual clock until `promise` settles (bounded: fails, never hangs). */
export async function drive(clock, promise, { step = 100, max = 2000 } = {}) {
  let done = false;
  const tracked = promise.finally(() => (done = true));
  for (let i = 0; i < max && !done; i += 1) {
    await clock.advance(step);
  }
  return within(tracked, 1000);
}
