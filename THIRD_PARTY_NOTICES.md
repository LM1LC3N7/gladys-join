# Third-party notices

The protocol of this integration (`src/join.js`) follows the official documentation "Join API" of joaoapps
(joaoapps.com/join/api/, read on 2026-12-02) and the answers of the public API seen that day (the JSON envelope
`success` / `errorMessage` / `userAuthError`). No code of joaoapps nor of any other project is copied or
ported; no Join library is used. Join and Tasker are products of joaoapps.

The `/data` store (`src/store.js`) and the send queue come from gladys-synology-chat (Apache-2.0, same
author). The test servers and clocks in `test/kit/` come from gladys-testkit (Apache-2.0, same author).

Runtime dependency: `@gladysassistant/integration-sdk` (Apache-2.0), installed from npm.
