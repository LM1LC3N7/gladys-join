// -----------------------------------------------------------------------------
// The SDK handlers, wired to the JoinApp (index.js calls it before connect();
// the tests call it on the SDK's fake Gladys).
// -----------------------------------------------------------------------------

import { ACTIONS, SCENE_ACTIONS } from './constants.js';

export function registerHandlers(gladys, app, logger) {
  // Gladys -> Join: the scene actions.
  gladys.onSceneAction(SCENE_ACTIONS.NOTIFY, (fields) => app.sceneNotify(fields));
  gladys.onSceneAction(SCENE_ACTIONS.COMMAND, (fields) => app.sceneCommand(fields));
  // The buttons of the Configuration screen.
  gladys.onAction(ACTIONS.TEST, (fields) => app.testNotification(fields));
  gladys.onAction(ACTIONS.LIST, () => app.listDevices());
  // The configuration saved by the user.
  gladys.onConfigUpdated((config) => app.start(config));
  gladys.on('connected', () =>
    app.onConnected().catch((err) => logger.error(`Start failed (${err?.name ?? 'error'})`)),
  );
  gladys.handleShutdown(() => app.stop());
}
