// -----------------------------------------------------------------------------
// The manifest is the contract with Gladys and the store: these tests tie it
// to the code, so a key renamed on one side only fails here.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_CONFIG } from '../src/config.js';
import {
  ACTIONS,
  MAX_COMMAND_LENGTH,
  MAX_TEXT_LENGTH,
  REQUEST_TIMEOUT,
  SCENE_ACTIONS,
  SCENE_DEADLINE,
  TEST_DEADLINE,
  USER_AGENT,
  VERSION,
} from '../src/constants.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('gladys-assistant-integration.json'));
const handlers = read('src/handlers.js');

function* texts(node, path = '') {
  if (Array.isArray(node)) {
    for (const [i, entry] of node.entries()) yield* texts(entry, `${path}[${i}]`);
  } else if (node && typeof node === 'object') {
    if ('en' in node || 'fr' in node) {
      yield [path, node];
      return;
    }
    for (const [key, value] of Object.entries(node)) yield* texts(value, `${path}.${key}`);
  }
}

const allFields = [
  ...manifest.config_schema,
  ...manifest.actions.flatMap((a) => a.fields ?? []),
  ...manifest.scene_actions.flatMap((a) => a.fields ?? []),
];

test('the store basics: one version everywhere, never pinned', () => {
  assert.equal(manifest.manifest_version, 1);
  assert.equal(manifest.type, 'provider');
  assert.equal(manifest.gladys_version, '>=5.1.0');
  assert.equal(manifest.countries, undefined, 'worldwide: no countries');
  assert.equal(manifest.keywords, undefined);
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.name, 'gladys-join');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.version, pkg.version);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(VERSION, pkg.version);
  assert.ok(USER_AGENT.startsWith(`gladys-join/${pkg.version} (+https://github.com/LM1LC3N7/`));
  assert.equal(manifest.docker_image, `ghcr.io/lm1lc3n7/gladys-join:${manifest.version}`);
  assert.equal(pkg.scripts.test, 'node --test --test-timeout=60000');
  assert.match(pkg.dependencies['@gladysassistant/integration-sdk'], /^\^0\.16\./);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/LM1LC3N7/gladys-join/main/cover.png',
  );
  assert.deepEqual(manifest.transports, ['cloud']);
  assert.deepEqual(manifest.categories, ['notifications']);
  for (const lang of ['en', 'fr']) {
    const length = manifest.description[lang].length;
    assert.ok(length >= 10 && length <= 100, `description.${lang}: ${length} characters`);
    const docs = read(`docs/${lang}.md`);
    assert.ok(docs.length >= 300);
    assert.match(docs, /not\s+affiliated\s+with\s+joaoapps|sans\s+lien\s+avec\s+joaoapps/i);
    assert.match(
      docs,
      /never\s+been\s+tested\s+with\s+a\s+real\s+(Join\s+)?(account|device)|jamais\s+été\s+testée\s+avec\s+un\s+vrai\s+(compte|appareil)/i,
    );
  }
});

test('every text is in English and French', () => {
  for (const [path, text] of texts(manifest)) {
    for (const lang of ['en', 'fr']) assert.ok(text[lang]?.trim(), `${path} needs ${lang}`);
  }
  for (const field of allFields.filter((f) => f.placeholder !== undefined)) {
    assert.equal(typeof field.placeholder, 'object', `${field.key}: placeholder`);
  }
});

test('no network capture, no extra container, no device, no webhook', () => {
  for (const key of ['network_discovery', 'network_wake', 'containers', 'widgets', 'webhooks']) {
    assert.equal(manifest[key], undefined, key);
  }
  assert.equal(manifest.scene_triggers, undefined);
});

test('the configuration matches the code; the secret without default; no gladys_ key', () => {
  const fields = Object.fromEntries(manifest.config_schema.map((f) => [f.key, f]));
  for (const [key, value] of Object.entries(DEFAULT_CONFIG)) {
    assert.deepEqual(fields[key]?.default, value, key);
  }
  for (const field of manifest.config_schema.filter((f) => f.default !== undefined)) {
    assert.ok(field.key in DEFAULT_CONFIG, `${field.key} has no default in the code`);
  }
  for (const field of manifest.config_schema) assert.doesNotMatch(field.key, /^gladys_/, field.key);
  assert.deepEqual(
    manifest.config_schema.filter((f) => f.type === 'secret').map((f) => f.key),
    ['api_key'],
  );
  const secret = fields.api_key;
  assert.equal(secret.default, undefined);
  assert.equal(secret.required, true);
  assert.match(secret.description.fr, /gardée par Gladys dans sa base, jamais réaffichée/);
  assert.match(secret.description.en, /kept by Gladys in its database, never shown again/);
  assert.equal(fields.devices.required, true);
  assert.equal(fields.allowed_commands.required, false);
  for (const section of manifest.config_schema.filter((f) => f.type === 'section')) {
    for (const lang of ['en', 'fr']) {
      assert.ok(section.description[lang].length <= 1000, `${section.key}.${lang}`);
    }
    assert.ok((section.links ?? []).every((l) => l.url.startsWith('https://')));
  }
});

test('supported_options: none published (no device); the core rules hold if some appear', () => {
  const options = [];
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      if (Array.isArray(node.supported_options)) options.push(...node.supported_options);
      Object.values(node).forEach(walk);
    }
  };
  walk(manifest);
  for (const o of options) {
    assert.equal(typeof o.label, 'string');
    assert.equal(o.label, o.label.trim());
    assert.ok(o.label.length > 0);
  }
  assert.equal(options.length, 0);
});

test('actions and scene actions are the ones the code handles, within Gladys delays', () => {
  assert.deepEqual(
    manifest.actions.map((a) => a.key),
    Object.values(ACTIONS),
  );
  assert.ok(handlers.includes('onAction(ACTIONS.TEST'));
  assert.ok(handlers.includes('onAction(ACTIONS.LIST'));
  for (const action of manifest.actions) {
    assert.ok(action.timeout_seconds * 1000 >= TEST_DEADLINE + REQUEST_TIMEOUT + 3000);
  }
  assert.deepEqual(
    manifest.scene_actions.map((a) => a.key),
    Object.values(SCENE_ACTIONS),
  );
  assert.ok(handlers.includes('onSceneAction(SCENE_ACTIONS.NOTIFY'));
  assert.ok(handlers.includes('onSceneAction(SCENE_ACTIONS.COMMAND'));
  for (const action of manifest.scene_actions) {
    assert.ok(action.timeout_seconds * 1000 >= SCENE_DEADLINE + REQUEST_TIMEOUT + 3000);
    assert.equal(action.outputs, undefined);
    for (const field of action.fields) assert.equal(field.type, 'string', field.key);
  }
  const [notify, command] = manifest.scene_actions;
  assert.ok(notify.description.en.includes(String(MAX_TEXT_LENGTH)));
  assert.ok(command.description.en.includes(String(MAX_COMMAND_LENGTH)));
});

test('the image ships the license and the notices', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /COPY [^\n]*LICENSE[^\n]*THIRD_PARTY_NOTICES\.md/);
  assert.match(dockerfile, /npm ci --omit=dev --ignore-scripts/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /joaoapps/);
});
