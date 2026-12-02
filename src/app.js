// -----------------------------------------------------------------------------
// The integration itself. index.js only wires the SDK handlers to it.
//
// Gladys -> Join: the scene actions "Send a Join notification" and "Send a
// Join Tasker command", the test button and the "List my Join devices" button
// call the Join API (one GET each, the API key in its URL). One request in
// flight, at least SEND_GAP between two, at most QUEUE_MAX waiting, each
// dropped ("nothing sent") when not started within its deadline. A 429 or a
// 5xx of Join pauses every request (60 s doubled up to 1 h, a longer
// Retry-After honoured up to 6 h), the end of the pause kept in /data for a
// restart. A push is never sent twice by the integration: one that left
// without a readable answer is reported "sent, without confirmation".
//
// Recipients and Tasker commands are fixed by the user in the configuration:
// a scene picks one of the recipients (or all of them) and sends only a
// command whose name is in the allowed list.
//
// A key refused by Join ("User Not Authenticated" on a push): no scene sends
// anything more with it (no automatic try), until another key is saved or a
// click on a button succeeds. Kept across restarts as two 8-bit salted marks
// of the key in /data (never the key): a new key is always tried while the
// process runs (compared with the refused value, kept in memory only), and
// after a restart it is taken for the refused one only if both marks match
// (1 chance in 65 536).
//
// Clocks: `monotonic` decides (gap, deadlines, pause); the wall clock only
// dates the pause kept in /data. Each decision reads each clock once.
// -----------------------------------------------------------------------------

import { createHmac, randomBytes } from 'node:crypto';
import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig, pickDevices, sendBlocker } from './config.js';
import {
  API_HOST,
  CONFIG_RETRY_MAX,
  CONFIG_RETRY_MIN,
  MAX_ANSWER_BYTES,
  MAX_LIST_BYTES,
  PAUSE_MAX,
  PAUSE_MIN,
  QUEUE_MAX,
  REQUEST_TIMEOUT,
  RETRY_AFTER_MAX,
  SCENE_DEADLINE,
  SEND_GAP,
  TEST_DEADLINE,
} from './constants.js';
import { CODES, JoinError, getJson } from './http.js';
import { T } from './i18n.js';
import {
  checkCommand,
  interpretAnswer,
  listPath,
  listedDevices,
  prepareText,
  prepareTitle,
  pushPath,
} from './join.js';
import { createFileStore } from './store.js';

/** A request that failed: `failure` says why (T.failure), `notSent` if nothing left. */
export class SendFailure extends Error {
  constructor(failure) {
    const text = T.failure(failure);
    super(text.en);
    this.name = 'SendFailure';
    this.failure = failure;
    this.text = text;
    this.notSent = ['not_sent', 'paused', 'blocked'].includes(failure.kind);
  }
}

const notSent = (reason) => new SendFailure({ kind: 'not_sent', reason });
const minutesOf = (ms) => Math.max(1, Math.ceil(ms / 60_000));
const isMark = (v) => Number.isInteger(v) && v >= 0 && v <= 255;

export class JoinApp {
  constructor({
    gladys,
    logger = createLogger({ name: 'join' }),
    store = createFileStore(),
    now = () => Date.now(),
    monotonic = () => performance.now(),
    timers = { setTimeout, clearTimeout },
    request = getJson,
    endpoint = { host: API_HOST, port: 443 },
  }) {
    this.gladys = gladys;
    this.logger = logger;
    this.store = store;
    this.now = now;
    this.monotonic = monotonic;
    this.timers = timers;
    this.request = request;
    this.endpoint = endpoint;

    this.config = normalizeConfig();
    this.configRead = false;
    this.closed = false;
    this.generation = 0;
    this.lastStatus = undefined;
    this.lastError = undefined;

    this.queue = [];
    this.busy = false;
    this.lastStart = undefined;
    this.pumpTimer = undefined;
    this.pauseUntil = undefined;
    this.pauseLevel = 0;
    this.pauseTimer = undefined;
    this.configTimer = undefined;
    this.configDelay = CONFIG_RETRY_MIN;

    /** The refused key: its value in memory only, its two marks in /data. */
    this.refusedKey = undefined;
    this.refusedMarks = null;
    this.salt = undefined;

    this.loadState();
  }

  // --- /data -------------------------------------------------------------------

  loadState() {
    const loaded = this.store.load();
    this.storeOk = loaded.ok;
    if (!loaded.ok) {
      this.logger.warn(`State file unreadable (${loaded.code}): kept as is, never overwritten`);
      return;
    }
    const { pauseUntil, pauseLevel, salt, refusedA, refusedB } = loaded.data;
    const wall = this.now();
    const mono = this.monotonic();
    if (Number.isInteger(pauseLevel) && pauseLevel >= 0 && pauseLevel <= 20) {
      this.pauseLevel = pauseLevel;
    }
    // A pause further than the longest one possible is not ours: ignored.
    if (Number.isFinite(pauseUntil) && pauseUntil > wall && pauseUntil - wall <= RETRY_AFTER_MAX) {
      this.pauseUntil = mono + (pauseUntil - wall);
      this.armPauseTimer(pauseUntil - wall);
    }
    if (typeof salt === 'string' && /^[0-9a-f]{32}$/.test(salt)) {
      this.salt = salt;
      if (isMark(refusedA) && isMark(refusedB)) this.refusedMarks = [refusedA, refusedB];
    }
  }

  async saveState() {
    if (!this.storeOk || this.closed) return false;
    const remaining = this.pauseUntil === undefined ? 0 : this.pauseUntil - this.monotonic();
    try {
      await this.store.save({
        pauseUntil: remaining > 0 ? this.now() + remaining : null,
        pauseLevel: this.pauseLevel,
        ...(this.salt ? { salt: this.salt } : {}),
        refusedA: this.refusedMarks?.[0] ?? null,
        refusedB: this.refusedMarks?.[1] ?? null,
      });
      return true;
    } catch (err) {
      this.logger.warn(`State file not written (${String(err?.code ?? 'error').slice(0, 20)})`);
      return false;
    }
  }

  /** Two 8-bit salted marks of a key, under two different labels. */
  marksOf(key) {
    const mark = (label) => createHmac('sha256', this.salt).update(`${label}:${key}`).digest()[0];
    return [mark('a'), mark('b')];
  }

  keyRefused(config = this.config) {
    return config.key.value !== undefined && config.key.value === this.refusedKey;
  }

  /** Join refused the key of a push: no scene uses it again by itself. */
  markRefused(key) {
    // A late answer for a key no longer configured changes nothing.
    if (key !== this.config.key.value) return;
    this.refusedKey = key;
    if (!this.salt) this.salt = randomBytes(16).toString('hex');
    this.refusedMarks = this.marksOf(key);
    this.saveState();
  }

  liftRefusal(key) {
    if (this.refusedKey !== key) return;
    this.refusedKey = undefined;
    this.refusedMarks = null;
    this.saveState();
  }

  // --- Lifecycle ---------------------------------------------------------------

  /** The `connected` event: read the configuration, retried while it fails. */
  async onConnected() {
    if (this.closed) return;
    this.clearConfigTimer();
    // A (re)connection publishes the status again, even unchanged.
    this.lastStatus = undefined;
    const generation = this.generation;
    let raw;
    try {
      raw = await this.gladys.getConfig();
    } catch (err) {
      if (this.closed || generation !== this.generation) return;
      this.logger.warn(`getConfig failed (${err?.status ?? err?.code ?? 'error'}): retrying`);
      const delay = this.configDelay;
      this.configDelay = Math.min(this.configDelay * 2, CONFIG_RETRY_MAX);
      this.configTimer = this.timers.setTimeout(() => {
        this.configTimer = undefined;
        this.onConnected().catch(() => {});
      }, delay);
      await this.updateStatus();
      return;
    }
    if (this.closed || generation !== this.generation) return;
    await this.start(raw);
  }

  /** A configuration read or saved: applied at once. */
  async start(raw) {
    if (this.closed) return;
    this.clearConfigTimer();
    this.configDelay = CONFIG_RETRY_MIN;
    const previous = this.config;
    this.config = normalizeConfig(raw);
    this.configRead = true;
    this.generation += 1;
    if (
      JSON.stringify([previous.key, previous.devices]) !==
      JSON.stringify([this.config.key, this.config.devices])
    ) {
      this.lastError = undefined;
    }
    // A refusal kept in /data, met for the first time since the start: it is
    // the refusal of this key only if both marks match; else it is dropped.
    if (this.refusedKey === undefined && this.refusedMarks) {
      const key = this.config.key.value;
      const marks = key === undefined ? null : this.marksOf(key);
      if (marks && marks[0] === this.refusedMarks[0] && marks[1] === this.refusedMarks[1]) {
        this.refusedKey = key;
      } else {
        this.refusedMarks = null;
        this.saveState();
      }
    }
    await this.updateStatus();
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    this.clearConfigTimer();
    if (this.pumpTimer !== undefined) this.timers.clearTimeout(this.pumpTimer);
    if (this.pauseTimer !== undefined) this.timers.clearTimeout(this.pauseTimer);
    this.pumpTimer = undefined;
    this.pauseTimer = undefined;
    for (const job of this.queue.splice(0)) {
      this.timers.clearTimeout(job.timer);
      job.reject(notSent('closed'));
    }
  }

  clearConfigTimer() {
    if (this.configTimer !== undefined) this.timers.clearTimeout(this.configTimer);
    this.configTimer = undefined;
  }

  // --- Status ------------------------------------------------------------------

  currentStatus() {
    if (!this.configRead) return [false, T.configUnread];
    const blocker = sendBlocker(this.config);
    if (blocker) return [false, T.blocker(blocker)];
    if (this.keyRefused()) return [false, T.keyRefused];
    const mono = this.monotonic();
    if (this.isPaused(mono)) return [false, T.paused(minutesOf(this.pauseUntil - mono))];
    if (this.lastError) return [false, T.failure(this.lastError)];
    const commands = this.config.commands === null ? null : this.config.commands.length;
    return [true, T.ready(this.config.devices.list.length, commands)];
  }

  async updateStatus() {
    if (this.closed) return;
    const [connected, message] = this.currentStatus();
    const key = JSON.stringify([connected, message]);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
    await this.gladys.setConnectionStatus(connected, message).catch((err) => {
      // Not shown: published again at the next change or connection.
      if (this.lastStatus === key) this.lastStatus = undefined;
      this.logger.warn(`setConnectionStatus failed (${err?.status ?? 'error'})`);
    });
  }

  /** updateStatus without waiting (errors already handled there). */
  publishStatus() {
    this.updateStatus().catch(() => {});
  }

  // --- Requests ----------------------------------------------------------------

  isPaused(mono) {
    return this.pauseUntil !== undefined && this.pauseUntil > mono;
  }

  /**
   * What stops a request now, before it is queued and again right before it
   * leaves (the configuration may have changed): a SendFailure, or null.
   * `job.click`: a button, which tries a refused key again; `job.list`: the
   * device list, which needs the key only.
   */
  refusal(config, job) {
    if (this.closed) return notSent('closed');
    if (!this.configRead) return notSent('config_unread');
    const blocker = job.list
      ? config.key.error
        ? `key_${config.key.error}`
        : ''
      : sendBlocker(config);
    if (blocker) return new SendFailure({ kind: 'blocked', reason: blocker });
    if (!job.click && this.keyRefused(config)) return new SendFailure({ kind: 'key_refused' });
    return null;
  }

  /**
   * Queues one request. `job.build(config)` gives its path (or throws a
   * SendFailure, nothing sent); it runs at enqueue and again right before the
   * request, on the configuration of that moment. Resolves the answer of Join
   * once it said `success: true`; rejects a SendFailure.
   */
  enqueue(job, deadline) {
    const refused = this.refusal(this.config, job);
    if (refused) return Promise.reject(refused);
    try {
      job.build(this.config);
    } catch (err) {
      return Promise.reject(err);
    }
    const mono = this.monotonic();
    if (this.isPaused(mono)) {
      return Promise.reject(
        new SendFailure({ kind: 'paused', minutes: minutesOf(this.pauseUntil - mono) }),
      );
    }
    if (this.queue.length >= QUEUE_MAX) return Promise.reject(notSent('queue_full'));
    return new Promise((resolve, reject) => {
      const entry = { job, resolve, reject };
      entry.timer = this.timers.setTimeout(() => {
        const index = this.queue.indexOf(entry);
        if (index === -1) return;
        this.queue.splice(index, 1);
        reject(notSent('deadline'));
      }, deadline);
      this.queue.push(entry);
      this.pump();
    });
  }

  pump() {
    if (this.busy || this.closed) return;
    if (this.pumpTimer !== undefined) {
      this.timers.clearTimeout(this.pumpTimer);
      this.pumpTimer = undefined;
    }
    while (this.queue.length > 0) {
      const mono = this.monotonic();
      if (this.isPaused(mono)) {
        const entry = this.queue.shift();
        this.timers.clearTimeout(entry.timer);
        entry.reject(
          new SendFailure({ kind: 'paused', minutes: minutesOf(this.pauseUntil - mono) }),
        );
        continue;
      }
      const wait = this.lastStart === undefined ? 0 : this.lastStart + SEND_GAP - mono;
      if (wait > 0) {
        this.pumpTimer = this.timers.setTimeout(
          () => {
            this.pumpTimer = undefined;
            this.pump();
          },
          Math.min(wait, SEND_GAP),
        );
        return;
      }
      const entry = this.queue.shift();
      this.timers.clearTimeout(entry.timer);
      this.busy = true;
      this.lastStart = mono;
      this.deliver(entry.job)
        .then(entry.resolve, entry.reject)
        .finally(() => {
          this.busy = false;
          this.pump();
        });
      return;
    }
  }

  /** The request of one job, right after it left the queue. */
  async deliver(job) {
    const config = this.config;
    const refused = this.refusal(config, job);
    if (refused) throw refused;
    const path = job.build(config);
    const key = config.key.value;
    let answer;
    try {
      answer = await this.request(
        { ...this.endpoint, path },
        { timeout: REQUEST_TIMEOUT, maxBytes: job.list ? MAX_LIST_BYTES : MAX_ANSWER_BYTES },
      );
    } catch (err) {
      // Only our own codes: an unknown error is never shown (it might quote the URL).
      const reason = err instanceof JoinError ? err.code : CODES.UNREACHABLE;
      const failure =
        err instanceof JoinError && err.notSent === false
          ? { kind: 'unconfirmed', reason }
          : { kind: 'not_sent', reason };
      this.recordFailure(config, failure, job);
      throw new SendFailure(failure);
    }
    const meaning = interpretAnswer(answer, { wallNow: this.now(), key });
    if (meaning.kind === 'ok') {
      this.recordSuccess(config, key);
      return meaning.data;
    }
    let failure;
    if (meaning.kind === 'pause') {
      const ms = this.startPause(meaning.retryAfter);
      failure = { kind: 'pause_started', status: answer.status, minutes: minutesOf(ms) };
    } else if (meaning.kind === 'unconfirmed') {
      failure = { kind: 'unconfirmed', reason: 'unconfirmed' };
    } else {
      failure = { ...meaning };
      // The device list is a secondary route: its refusal is shown, never kept.
      if (meaning.kind === 'key_refused' && !job.list) this.markRefused(key);
    }
    this.recordFailure(config, failure, job);
    throw new SendFailure(failure);
  }

  /**
   * The outcome of a request: kept for the status, which is published (and
   * /data written) WITHOUT waiting: neither may hold the queue nor the ack.
   */
  recordFailure(config, failure, job) {
    this.logger.warn(
      `${job.list ? 'Device list' : 'Push'} failed: ${failure.kind} ${failure.reason ?? failure.status ?? ''}`.trim(),
    );
    if (config !== this.config) return;
    // The device list never changes the status, except a pause (every route waits).
    if (job.list && failure.kind !== 'pause_started') return;
    this.lastError = failure.kind === 'key_refused' ? undefined : failure;
    this.publishStatus();
  }

  recordSuccess(config, key) {
    if (this.pauseLevel !== 0) {
      this.pauseLevel = 0;
      this.saveState();
    }
    this.liftRefusal(key);
    if (config !== this.config) return;
    this.lastError = undefined;
    this.publishStatus();
  }

  /** A 429/5xx: every request paused, kept in /data. Returns the length (ms). */
  startPause(retryAfter) {
    this.pauseLevel = Math.min(this.pauseLevel + 1, 20);
    const doubled = Math.min(PAUSE_MIN * 2 ** (this.pauseLevel - 1), PAUSE_MAX);
    const ms = Math.min(Math.max(doubled, retryAfter ?? 0), RETRY_AFTER_MAX);
    this.pauseUntil = this.monotonic() + ms;
    this.armPauseTimer(ms);
    // Kept for a restart, never awaited: a slow /data never holds the queue.
    this.saveState();
    return ms;
  }

  /** Only to refresh the status when the pause ends (a finite delay). */
  armPauseTimer(ms) {
    if (this.closed) return;
    if (this.pauseTimer !== undefined) this.timers.clearTimeout(this.pauseTimer);
    this.pauseTimer = this.timers.setTimeout(() => {
      this.pauseTimer = undefined;
      if (this.lastError?.kind === 'pause_started') this.lastError = undefined;
      this.publishStatus();
    }, ms);
  }

  // --- Jobs --------------------------------------------------------------------

  notificationJob({ title, text, device }, click = false) {
    const body = prepareText(text);
    const head = prepareTitle(title);
    return {
      click,
      build: (config) => {
        if (!body) throw notSent('empty');
        const devices = pickDevices(config, device);
        if (devices.error) throw notSent(devices.error);
        const path = pushPath({ key: config.key.value, devices, title: head, text: body });
        if (!path) throw notSent('too_long');
        return path;
      },
    };
  }

  commandJob({ command, device }) {
    return {
      click: false,
      build: (config) => {
        if (config.commands === null) throw notSent('commands_invalid');
        const checked = checkCommand(command, config.commands);
        if (checked.error) throw notSent(checked.error);
        const devices = pickDevices(config, device);
        if (devices.error) throw notSent(devices.error);
        // No title: Join hands the text to Tasker (or EventGhost) as a command.
        const path = pushPath({ key: config.key.value, devices, text: checked.text });
        if (!path) throw notSent('too_long');
        return path;
      },
    };
  }

  // --- Scene actions and buttons -----------------------------------------------

  async runScene(job) {
    try {
      await this.enqueue(job, SCENE_DEADLINE);
    } catch (err) {
      // The scene log shows the message; the scene goes on.
      throw new Error(err instanceof SendFailure ? err.message : 'Nothing sent', { cause: err });
    }
    return undefined;
  }

  sceneNotify(fields = {}) {
    return this.runScene(this.notificationJob(fields ?? {}));
  }

  sceneCommand(fields = {}) {
    return this.runScene(this.commandJob(fields ?? {}));
  }

  async testNotification(fields = {}) {
    const device = typeof fields?.device === 'string' ? fields.device : '';
    let result;
    try {
      await this.enqueue(
        this.notificationJob({ title: T.testTitle, text: T.testText, device }, true),
        TEST_DEADLINE,
      );
      result = T.testSent;
    } catch (err) {
      result =
        err instanceof SendFailure
          ? err.text
          : T.failure({ kind: 'not_sent', reason: 'unreachable' });
    }
    this.publishStatus();
    return result;
  }

  async listDevices() {
    // Only the key is needed: the recipients may still be empty.
    const job = { click: true, list: true, build: (config) => listPath(config.key.value) };
    try {
      return T.listed(listedDevices(await this.enqueue(job, TEST_DEADLINE)));
    } catch (err) {
      return err instanceof SendFailure
        ? err.text
        : T.failure({ kind: 'not_sent', reason: 'unreachable' });
    }
  }
}
