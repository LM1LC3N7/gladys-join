// -----------------------------------------------------------------------------
// The Join protocol, from the official doc "Join API" (joaoapps.com/join/api/,
// read 2026-12-02) and the answers of the API seen that day. Pure: no I/O.
//
// Send Push: GET /_ah/api/messaging/v1/sendPush with URL parameters (all URL
// encoded): `apikey`, `deviceId` (one device or one group) or `deviceIds` (a
// comma separated list), `title` (with it, Join always shows a notification),
// `text` (without a title: usually a Tasker or EventGhost command).
// List Devices: GET /_ah/api/registration/v1/listDevices?apikey=...
//
// Both answer in JSON, `{"success": true, ...}` or `{"success": false,
// "errorMessage": "...", "userAuthError": ...}`. A wrong or missing key gives
// HTTP 200 with `"errorMessage": "User Not Authenticated"` (seen 2026-12-02,
// `userAuthError` false then): the only answer taken for a refused key.
//
// The key travels in the URL: the URL built here never goes to a log, a status
// nor an error, and a text of Join shown to the user has the key masked.
// -----------------------------------------------------------------------------

import {
  DEFAULT_TITLE,
  LIST_PATH,
  MAX_COMMAND_LENGTH,
  MAX_ERROR_TEXT,
  MAX_LISTED,
  MAX_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_BYTES,
  RETRY_AFTER_MAX,
  SEND_PATH,
} from './constants.js';

// eslint-disable-next-line no-control-regex
const CONTROL_BUT_LINES = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;
// A command refuses C0/C1 controls and every Unicode blank or invisible but the
// plain space (NBSP, line/paragraph separators, zero width, BOM...).
const HAS_CONTROL =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u00a0\u00ad\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u3000\ufeff]/;

const asString = (value) =>
  value === undefined || value === null ? '' : typeof value === 'string' ? value : String(value);

/** Cut at `max` characters (code points), an ellipsis marking the cut. */
function cut(clean, max) {
  const chars = [...clean];
  if (chars.length <= max) return clean;
  return `${chars
    .slice(0, max - 1)
    .join('')
    .trimEnd()}…`;
}

/**
 * The text of a notification: line ends normalized, control characters
 * removed, trimmed, cut at MAX_TEXT_LENGTH characters. '' when nothing is left.
 */
export function prepareText(value, max = MAX_TEXT_LENGTH) {
  const clean = asString(value).replace(/\r\n?/g, '\n').replace(CONTROL_BUT_LINES, '').trim();
  return cut(clean, max);
}

/** The title: one line, cut at MAX_TITLE_LENGTH; DEFAULT_TITLE when empty. */
export function prepareTitle(value) {
  const clean = asString(value).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  return clean ? cut(clean, MAX_TITLE_LENGTH) : DEFAULT_TITLE;
}

/**
 * A Tasker command, checked against the names the user allowed: the name is
 * the part before the first `=:=` (Join and AutoApps' separator), compared
 * exactly (case included); the parameters after it are free. Never cut.
 * -> { text } or { error: 'no_commands' | 'command_empty' | 'command_too_long'
 * | 'command_invalid' | 'command_not_allowed' }.
 */
export function checkCommand(value, allowed) {
  if (!Array.isArray(allowed) || allowed.length === 0) return { error: 'no_commands' };
  const raw = asString(value).trim();
  if (!raw) return { error: 'command_empty' };
  if ([...raw].length > MAX_COMMAND_LENGTH) return { error: 'command_too_long' };
  if (HAS_CONTROL.test(raw)) return { error: 'command_invalid' };
  const at = raw.indexOf('=:=');
  const name = at === -1 ? raw : raw.slice(0, at);
  if (!allowed.includes(name)) return { error: 'command_not_allowed' };
  return { text: raw };
}

const encode = (params) =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

/**
 * The path (query included) of one push. `title` undefined: a command (text
 * only). A notification whose path would pass MAX_URL_BYTES has its text cut
 * shorter; a command is refused (`null`).
 */
export function pushPath({ key, devices, title, text }) {
  const target =
    devices.group || devices.list.length === 1
      ? { deviceId: devices.list[0] }
      : { deviceIds: devices.list.join(',') };
  const build = (t) =>
    `${SEND_PATH}?${encode({ apikey: key, ...target, ...(title === undefined ? {} : { title }), text: t })}`;
  let path = build(text);
  if (Buffer.byteLength(path) <= MAX_URL_BYTES) return path;
  if (title === undefined) return null;
  // The longest prefix of the text that fits (binary search on characters).
  const chars = [...text];
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (Buffer.byteLength(build(`${chars.slice(0, mid).join('')}…`)) <= MAX_URL_BYTES) low = mid;
    else high = mid - 1;
  }
  path = build(`${chars.slice(0, low).join('').trimEnd()}…`);
  return Buffer.byteLength(path) <= MAX_URL_BYTES && low > 0 ? path : null;
}

export const listPath = (key) => `${LIST_PATH}?${encode({ apikey: key })}`;

/** Retry-After (seconds or an HTTP date) in ms, capped; undefined when unreadable. */
export function retryAfterMs(header, wallNow) {
  const raw = Array.isArray(header) ? header[0] : header;
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const value = raw.trim();
  let ms;
  if (/^\d{1,9}$/.test(value)) {
    ms = Number(value) * 1000;
  } else {
    const at = Date.parse(value);
    if (!Number.isFinite(at)) return undefined;
    ms = at - wallNow;
  }
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return Math.min(ms, RETRY_AFTER_MAX);
}

/** A text of Join made safe to show: one line, bounded, the key masked. */
export function safeText(value, key) {
  let clean = asString(value).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  if (key) {
    for (const form of new Set([key, encodeURIComponent(key)]))
      clean = clean.split(form).join('***');
  }
  return cut(clean, MAX_ERROR_TEXT);
}

/**
 * What an answer of Join means:
 *   { kind: 'ok', data }
 *   { kind: 'pause', retryAfter? }  429 or 5xx: nothing more until the pause ends
 *   { kind: 'key_refused' }         "User Not Authenticated" only
 *   { kind: 'refused', message }    another `success: false` (message safe to show)
 *   { kind: 'redirect', status }    never followed (the URL holds the key)
 *   { kind: 'http', status }        another HTTP status (401/403 included: not a refused key)
 *   { kind: 'unconfirmed' }         2xx, but not the expected JSON
 */
export function interpretAnswer({ status, headers = {}, body }, { wallNow, key }) {
  if (status === 429 || (status >= 500 && status <= 599)) {
    return { kind: 'pause', retryAfter: retryAfterMs(headers['retry-after'], wallNow) };
  }
  if (status >= 300 && status <= 399) return { kind: 'redirect', status };
  if (status < 200 || status > 299) return { kind: 'http', status };
  let parsed;
  try {
    parsed = JSON.parse(Buffer.isBuffer(body) ? body.toString('utf8') : asString(body));
  } catch {
    return { kind: 'unconfirmed' };
  }
  if (!parsed || typeof parsed !== 'object' || typeof parsed.success !== 'boolean') {
    return { kind: 'unconfirmed' };
  }
  if (parsed.success === true) return { kind: 'ok', data: parsed };
  if (parsed.errorMessage === 'User Not Authenticated') {
    return { kind: 'key_refused' };
  }
  return { kind: 'refused', message: safeText(parsed.errorMessage, key) };
}

/** The devices of a `listDevices` answer: [{ name, id }], bounded, the account never kept. */
export function listedDevices(data) {
  const records = Array.isArray(data?.records) ? data.records : [];
  const out = [];
  for (const r of records) {
    if (out.length >= MAX_LISTED) break;
    const id =
      typeof r?.deviceId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.deviceId) ? r.deviceId : '';
    if (!id) continue;
    out.push({ id, name: safeText(r.deviceName, '').slice(0, 60) || '?' });
  }
  return { devices: out, more: records.length > out.length };
}
