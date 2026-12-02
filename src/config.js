// -----------------------------------------------------------------------------
// The configuration the user fills (manifest `config_schema`), normalized: the
// rest of the code never deals with `undefined` or a raw string from a form.
//
// The API key is a secret (Join takes it in the URL of every request): it is
// checked here, never logged nor shown, and an error about it never repeats it.
// The recipients and the allowed Tasker commands are fixed here, by the user:
// a scene can only pick among them.
// -----------------------------------------------------------------------------

import { GROUPS, MAX_COMMAND_NAME, MAX_COMMANDS, MAX_DEVICES } from './constants.js';

/** The defaults of the manifest (`test/manifest.test.js` ties both): none. */
export const DEFAULT_CONFIG = {};

const text = (value) => (typeof value === 'string' ? value.trim() : '');
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
/** A Join API key (32 hexadecimal digits today; a little wider, never a separator). */
const KEY = /^[A-Za-z0-9_-]{16,128}$/;
/** A device id as `listDevices` gives it (32 hexadecimal digits today). */
const DEVICE_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** -> { value } or { error: 'missing' | 'invalid' } (never the key itself in an error). */
export function parseKey(value) {
  const raw = text(value);
  if (!raw) return { error: 'missing' };
  if (!KEY.test(raw)) return { error: 'invalid' };
  return { value: raw };
}

/**
 * The recipients: one group of the doc (`group.android`...) alone, or up to
 * MAX_DEVICES device ids, separated by commas, semicolons or spaces.
 * -> { list: string[], group: boolean } or { error: 'missing' | 'invalid' |
 * 'too_many' | 'group_alone' }.
 */
export function parseDevices(value) {
  const raw = text(value);
  if (!raw) return { error: 'missing' };
  if (CONTROL.test(raw)) return { error: 'invalid' };
  const list = [...new Set(raw.split(/[\s,;]+/).filter(Boolean))];
  if (list.length > MAX_DEVICES) return { error: 'too_many' };
  const groups = list.filter((d) => GROUPS.includes(d));
  if (groups.length > 0) {
    return list.length === 1 ? { list, group: true } : { error: 'group_alone' };
  }
  if (!list.every((d) => DEVICE_ID.test(d))) {
    return { error: 'invalid' };
  }
  return { list, group: false };
}

/**
 * The Tasker command names a scene may send (the part before `=:=`),
 * separated by commas. -> string[] (empty: no command allowed) or null when
 * one cannot be read or there are too many.
 */
export function parseCommands(value) {
  const raw = text(value);
  if (!raw) return [];
  if (CONTROL.test(raw)) return null;
  const names = [
    ...new Set(
      raw
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean),
    ),
  ];
  if (names.length > MAX_COMMANDS) return null;
  if (!names.every((n) => n.length > 0 && n.length <= MAX_COMMAND_NAME && !n.includes('=:='))) {
    return null;
  }
  return names;
}

export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    key: parseKey(source.api_key),
    devices: parseDevices(source.devices),
    /** [] none, null invalid. */
    commands: parseCommands(source.allowed_commands),
  };
}

/** What stops any push from being sent, '' when nothing does. */
export function sendBlocker(config) {
  if (config.key.error) return `key_${config.key.error}`;
  if (config.devices.error) return `devices_${config.devices.error}`;
  return '';
}

/**
 * The recipients of one push: every configured one when `device` is empty,
 * else exactly one of them (never another). -> { list, group } or { error }.
 */
export function pickDevices(config, device) {
  const wanted = text(typeof device === 'string' ? device : '');
  if (!wanted) return config.devices;
  if (!config.devices.list?.includes(wanted)) return { error: 'device_unknown' };
  return { list: [wanted], group: GROUPS.includes(wanted) };
}
