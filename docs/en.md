# Join (unofficial)

Send notifications and Tasker commands from your Gladys scenes to your Android devices (and the other
devices of your Join account), through the official [Join API](https://joaoapps.com/join/api/).

Unofficial connector, not affiliated with joaoapps. It follows the official API documentation; it has
**never been tested with a real Join account** yet (only against a fake Join API on the local machine).

## What you need

- The Join app on your devices, signed in with your account.
- Your Join API key: on the [Join website](https://joinjoaomgcd.appspot.com/), click a device, then
  **Join API** (or "Create a Join API link for your device"): the key is shown there.

## Configuration

1. **Join API key**: paste it. It lets anyone push to your devices: kept by Gladys in its database, never
   shown again, sent only to the Join API. Join takes it in the URL of each request: the integration never
   writes that URL to a log, a status or an error.
2. Click **List my Join devices**: the names and ids of your devices appear (at most 20; the e-mail of the
   account is never shown).
3. **Recipients**: up to 10 device ids separated by commas, or one group alone (`group.all`,
   `group.android`, `group.phone`, `group.tablet`, `group.pc`, `group.windows10`).
4. **Allowed Tasker commands** (optional): the command names a scene may send, separated by commas. Empty:
   no command can be sent.
5. Click **Send a test notification**.

## Scene actions

- **Send a Join notification**: a title (empty: "Gladys") and a text (cut at 1000 characters; a text that
  would make the request longer than 8000 bytes is cut shorter). A notification always has a title, so Join
  never takes it for a Tasker command. "One recipient only": one of the configured recipients, else nothing
  is sent.
- **Send a Join Tasker command**: `name=:=parameters` (at most 500 characters, never cut), sent as a text
  without title: Join hands it to Tasker (or EventGhost). Only a command whose name (the part before `=:=`,
  case included) is in **Allowed Tasker commands** leaves; the parameters are free.

Join only says it accepted the push: the API does not confirm the display on the device.

## Limits and errors

- One request at a time, one second apart, at most 10 waiting; a push not started within 15 s is dropped
  ("Nothing sent").
- A push that left without a readable answer is reported "sent, without confirmation" and is never sent
  again by the integration: check the device before sending it again.
- HTTP 429 or 5xx: every request (scenes and buttons) is paused, 1 min doubled up to 1 h (a longer
  `Retry-After` honoured up to 6 h), kept across restarts.
- **Key refused** (Join answers "User Not Authenticated" to a push): no scene sends anything more with this
  key, even after a restart, until you save another key or a click on **Send a test notification** (or a
  successful **List my Join devices**) proves it works again. A refusal on the device list alone is shown but
  never blocks the scenes. An HTTP 401 or 403 is never taken for a refused key.
- `/data` keeps the pause and two 8-bit salted marks of a refused key, never the key itself. A new key is
  always tried while the integration runs; after a restart, a new key whose two marks both match the refused
  one (1 chance in 65 536) waits for a click on the test button.
- Redirections are never followed (the URL holds the key); answers are limited to 16 KB (64 KB for the device
  list) and 10 s.

## Not in this version

Clipboard, SMS, calls, files, URLs to open, wallpapers, "find my device", volumes and media keys of the Join
API: left out on purpose (several act on the phone or cost money). Ask on the forum if you need one.

Join and its logo are trademarks of their respective owner. This integration is unofficial and is not affiliated with, endorsed or sponsored by Join or joaoapps.
