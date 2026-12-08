# Join for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for
[Join](https://joaoapps.com/join/) (joaoapps): scenes send notifications and Tasker commands to the devices of
your Join account, through the official Join API.

Unofficial, not affiliated with joaoapps. Written after the official doc "Join API"; **never tested with a
real Join account yet** (only against a fake Join API on the loopback interface).

- User guide: [English](docs/en.md), [français](docs/fr.md).
- Changes: [CHANGELOG.md](CHANGELOG.md). Decisions and next steps: [TODO.md](TODO.md). Rules for
  contributors: [CLAUDE.md](CLAUDE.md).

## How it works

- Scene action "Send a Join notification": one HTTPS GET to `sendPush` with the key, the recipients, a title
  (never empty) and the text in the URL. Scene action "Send a Join Tasker command": the same without title,
  only for a command name the user allowed. Recipients are fixed in the configuration.
- One request at a time, one second apart, at most 10 waiting, each dropped when not started within 15 s. A
  429 or 5xx pauses every request (1 min doubled up to 1 h, `Retry-After` up to 6 h), kept in `/data`. A push
  is never sent twice; one sent without a readable answer is reported "sent, without confirmation".
- The API key travels in the URL: the URL is never logged nor shown, a text of Join is shown with the key
  masked, and the request is written only on a TLS connection verified by an authority. A key Join refused
  stops the scenes (kept as two salted 8-bit marks in `/data`) until a new key or a successful button click.
- No device, no polling.

## Development

```bash
npm install
npm test          # node --test, against the SDK's fake Gladys and local fake servers
npm run lint
npm run format:check
npm run mutants   # mutation check of the guards (scripts/mutants.json), one at a time
npm run cover     # regenerates cover.png
```

Apache-2.0, see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Join and its logo are trademarks of their respective owner. This integration is unofficial and is not affiliated with, endorsed or sponsored by Join or joaoapps.
