/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import electronDialogInjectable from "../../../electron-app/features/electron-dialog.injectable";
import requestQuitOfAppInjectable from "../../../electron-app/features/require-quit.injectable";

import type { BrowserWindow, RenderProcessGoneDetails } from "electron";

/**
 * Handles a `render-process-gone` of a window's `webContents`. Nothing draws
 * the window anymore, on Linux and Windows not even its close button, so the
 * message comes from the main process. The window reloads only when the user
 * asks for it: a page that crashes every time cannot start a loop.
 */
const offerToReloadCrashedWindowInjectable = getInjectable({
  id: "offer-to-reload-crashed-window",

  instantiate: (di) => {
    const logger = di.inject(loggerInjectionToken);
    const dialog = di.inject(electronDialogInjectable);
    const requestQuitOfApp = di.inject(requestQuitOfAppInjectable);

    return async (
      windowId: string,
      browserWindow: BrowserWindow,
      reload: () => void,
      { reason, exitCode }: RenderProcessGoneDetails,
    ) => {
      logger.error(
        `[CREATE-ELECTRON-WINDOW]: Window "${windowId}" has crashed (reason: ${reason}, exit code: ${exitCode})`,
      );

      // Without a parent window the message would block the main process on macOS.
      const { response } = await dialog.showMessageBox(browserWindow, {
        type: "error",
        title: browserWindow.getTitle(),
        message: "The window has crashed",
        detail: `Its process ended unexpectedly (reason: ${reason}, exit code: ${exitCode}).`,
        buttons: ["Reload", "Quit"],
      });

      if (browserWindow.isDestroyed()) {
        return;
      }

      if (response === 0) {
        reload();
      } else {
        requestQuitOfApp();
      }
    };
  },
});

export default offerToReloadCrashedWindowInjectable;
