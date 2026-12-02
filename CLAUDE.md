# CLAUDE.md

Project rules for coding assistants (Claude Code reads this file) and for human
contributors.

## What this is

A Gladys Assistant **external integration** for Join (joaoapps): scenes send
notifications and Tasker commands to the devices of the user's Join account,
through the official Join API (`joaoapps.com/join/api/`). A Node.js service
(Node 22+, ESM, no build step) that runs in its own sandboxed Docker container
and talks to Gladys through
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js)
(v0.16), its only runtime dependency (the HTTP client is `node:https`).
Decisions are recorded in `TODO.md`.

## Commands

```bash
npm install
npm test                                  # node --test --test-timeout=60000
node --test test/app.test.js              # one file
npm run lint                              # ESLint
npm run format:check                      # Prettier, as the CI runs it
npm run mutants                           # mutation run (scripts/mutants.json), under memcap
npm run cover                             # regenerates cover.png
npx github:GladysAssistant/integration-store .   # store admission checks
```

The CI (`.github/workflows/ci.yml`) runs `format:check`, `lint` and `test` on
Node 22 and 24, and builds the Docker image.

## Architecture

```
index.js                          SDK wiring only (src/handlers.js registers before connect())
src/handlers.js                   every SDK handler -> JoinApp (shared with the tests)
src/app.js                        queue, pause, refused key, scene actions, buttons, status
src/http.js                       one HTTPS GET to Join: verified certificate, bounded, no redirect
src/join.js                       texts, commands, URL of a push, answers of Join (pure)
src/store.js                      /data/join-state.json (pause, marks of a refused key)
src/i18n.js                       every text the user reads (en, fr)
src/constants.js                  frozen keys, limits, timings
src/config.js                     key, recipients, allowed commands (normalization)
gladys-assistant-integration.json manifest: config_schema, buttons, scene actions
docs/en.md, docs/fr.md            user documentation, re-hosted by Gladys (mandatory)
test/                             node --test, fake Gladys, fake transport, local HTTPS servers (test/kit/)
scripts/mutants.mjs               mutation run of the guards
.github/scripts/release.mjs       release helpers (manifest bump, changelog), tested in test/
```

## Rules

- **Keys are forever.** The manifest keys users store (`config_schema`, the
  buttons, the scene actions `send_notification`, `send_command` and their
  fields) are never renamed.
- **The API key is in the URL** of every request (Join's API): the URL never
  goes to a log, a status, an error message nor `/data`; a text of Join is shown
  through `safeText` (key masked); a test checks it. Only our own error codes are
  shown, never the message of a library.
- **Fixed by the user**: the recipients and the allowed Tasker command names.
  A scene never reaches another device nor sends another command.
- **Never resent**: a push sent without a readable answer is reported, never retried.
- **A refused key** stops the scenes until a new key or a successful click;
  never an HTTP 401/403, never a refusal on the device list.
- **TLS**: Node's verification, never `rejectUnauthorized: false`.
- **Tests fail, never hang**: every wait is bounded (`within`, `drive`), and
  nothing is armed after `stop()`.
- **The container rootfs is read-only.** Write only under `/data`. Never write
  "encrypted" about a stored value: Gladys keeps it in clear in its database.
- **Versions belong to the Release workflow** (Actions → Release), except the
  first one (0.1.0, set by hand). `test/manifest.test.js` checks they agree.
- **Changelog.** Every user-visible change adds a line under `## [Unreleased]`
  in `CHANGELOG.md`. Never write a version heading.
- **Manifest.** Texts are `{ "en": ..., "fr": ... }` objects; the catalog
  `description` holds 10 to 100 characters per language.
- **User-facing text** is bilingual (English and French), docs kept in sync.
- **Style.** Prettier formats, ESLint catches mistakes. Comments explain why,
  in English. Tests never touch the network.
