// -----------------------------------------------------------------------------
// Constants of the Join integration. Manifest keys are forever: they are
// stored in the users' scenes.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

/** The version of package.json (bumped by the Release workflow, shipped in the image). */
export const VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;
export const USER_AGENT = `gladys-join/${VERSION} (+https://github.com/LM1LC3N7/gladys-join)`;

export const ACTIONS = { TEST: 'test_notification', LIST: 'list_devices' };
export const SCENE_ACTIONS = { NOTIFY: 'send_notification', COMMAND: 'send_command' };

/** The Join API (official doc joaoapps.com/join/api/, read 2026-12-02). */
export const API_HOST = 'joinjoaomgcd.appspot.com';
export const SEND_PATH = '/_ah/api/messaging/v1/sendPush';
export const LIST_PATH = '/_ah/api/registration/v1/listDevices';
/** The device groups the doc lists (a group is sent alone, as `deviceId`). */
export const GROUPS = [
  'group.all',
  'group.android',
  'group.windows10',
  'group.phone',
  'group.tablet',
  'group.pc',
];

/** Texts (characters): a longer notification text is cut with an ellipsis. */
export const MAX_TEXT_LENGTH = 1000;
export const MAX_TITLE_LENGTH = 100;
export const DEFAULT_TITLE = 'Gladys';
/** A command is never cut: a longer one is refused. */
export const MAX_COMMAND_LENGTH = 500;
/** The whole request line (path + query, key included), in bytes. */
export const MAX_URL_BYTES = 8000;
/** Configuration: devices, allowed commands. */
export const MAX_DEVICES = 10;
export const MAX_COMMANDS = 20;
export const MAX_COMMAND_NAME = 100;
/** The longest error text of Join shown to the user (key masked). */
export const MAX_ERROR_TEXT = 160;
/** The devices shown by the "List devices" button. */
export const MAX_LISTED = 20;

/** One request to Join: the whole exchange, and the answer size. */
export const REQUEST_TIMEOUT = 10_000;
export const MAX_ANSWER_BYTES = 16 * 1024;
export const MAX_LIST_BYTES = 64 * 1024;

/** The send queue: one request in flight, at least this gap between two. */
export const SEND_GAP = 1000;
/** At most this many pushes waiting; more are refused (nothing sent). */
export const QUEUE_MAX = 10;
/** A push not started within this delay is dropped (nothing sent). */
// Waiting + the request (REQUEST_TIMEOUT) stays under the timeout_seconds of
// the scene actions and of the buttons (30 s).
export const SCENE_DEADLINE = 15_000;
export const TEST_DEADLINE = 15_000;

/** The pause after a 429 or a 5xx of Join: doubled up to the maximum. */
export const PAUSE_MIN = 60_000;
export const PAUSE_MAX = 60 * 60_000;
/** A Retry-After above this is capped. */
export const RETRY_AFTER_MAX = 6 * 60 * 60_000;

/** getConfig() that fails: retried, doubled up to the maximum. */
export const CONFIG_RETRY_MIN = 5000;
export const CONFIG_RETRY_MAX = 5 * 60_000;

export const DEFAULT_STATE_FILE = '/data/join-state.json';
