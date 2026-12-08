# TODO — Join v1

Handoff document: what is done, what was decided, what comes next. Keep it up
to date at the end of every milestone.

## Working method

- One milestone at a time, one commit per milestone, tests green before moving on.
- After each milestone: `gi ci`, `npm audit --omit=dev`, `npm run mutants` (one
  at a time, under `memcap`), the store validator, then README, `docs/en.md`,
  `docs/fr.md`, `CHANGELOG.md` and this file.
- The `gladys-assistant-integration` topic is added at the first real release only.

## Status

- [x] **Milestone 1 — notifications and commands** (2026-12-02): scene actions
      "Send a Join notification" and "Send a Join Tasker command" (recipients
      and command names fixed in the configuration), test button, device list
      button, queue, pause after 429/5xx kept in /data, refused key kept as
      salted marks, docs en/fr. Tested against a fake Join API on the loopback
      interface only, never with a real Join account (no key available).
- [ ] **Milestone 2 — real account** (testers). To check first:
  - the answer of a valid key to a push (`{"success": true}` assumed, from the
    doc and the error envelope seen on 2026-12-02);
  - whether `deviceIds` accepts a group (a group is sent alone as `deviceId`
    for now);
  - the error messages of Join for an unknown device, and whether a rate limit
    exists (none published; 429/5xx handled anyway).

## Decisions

- **Version 0.1.0** set by hand in package.json, the lock, the manifest and
  `docker_image` (`ghcr.io/lm1lc3n7/gladys-join:0.1.0`).
- **Manifest**: `type: "provider"` (no device), `categories: ["notifications"]`,
  `transports: ["cloud"]`, `gladys_version: ">=5.1.0"` (scene actions), no
  `countries`, no `keywords`. Name "Join (unofficial)".
- **Reference**: the official doc only (no library, nothing ported). The doc
  gives the parameters, not the answers: the envelope `success` /
  `errorMessage` / `userAuthError` was read from the public API on 2026-12-02
  with a dummy key (HTTP 200, `"User Not Authenticated"`, `userAuthError`
  false: the message is what decides).
- **GET with the key in the URL**, as the doc describes; the URL (path +
  query) is capped at 8000 bytes: a notification text is cut shorter to fit, a
  command is refused, never cut.
- **Refused key**: only "User Not Authenticated" (the exact message, never `userAuthError` alone) on a
  push. Never HTTP 401/403, never on the device list (shown only). Scenes stop;
  the test button and the device list still try (a click); a success lifts it;
  a new key is always tried in the running process (compared with the refused
  value, in memory only). After a restart: two 8-bit HMAC marks (labels a, b,
  random salt in /data); a key whose two marks match stays refused until a
  click (1 in 65 536).
- **Notifications always carry a title** (default "Gladys"): Join hands a text
  without title to Tasker as a command; only "Send a Join Tasker command" sends
  that, and only for an allowed name (the part before `=:=`, exact, case
  included; parameters free, 500 characters at most, controls refused).
- **Recipients**: device ids (up to 10, `deviceIds`) or one group alone
  (`deviceId`); a scene picks all of them or exactly one of them.
- **Left out of v1**: clipboard, SMS/MMS, calls, files, URLs, wallpapers,
  find, volumes, interruption filter, media keys, say (some act on the phone,
  some cost money).
- **No daily cap**: Join is not billed per push; the queue (1/s, 10 waiting)
  bounds a runaway scene.
- **Never awaited on the path of a push**: the write of /data and
  `setConnectionStatus`.
- **Mutants** (`scripts/mutants.json`): see the last run in the milestone commit.

## Next patch

- Nothing open.

## Next patch

- Review r2 remark (`_lots/lot26/reviews/join-r2.md`): a partial quote of the key by Join (a substring) is not masked; mask any run of 8+ key characters.
- 2026-12-08 — Logo: not found; https://joaoapps.com/join/ shows only the site-wide Tasker logo in its header (cropped-taskernew-2.png, not a Join logo), https://joinjoaomgcd.appspot.com/ has only an app icon file; no brand or press page, no terms page; holder NOT readable (the footer says only © Kitxoo, with no trademark statement), so the notice says "their respective owner"; to confirm.
