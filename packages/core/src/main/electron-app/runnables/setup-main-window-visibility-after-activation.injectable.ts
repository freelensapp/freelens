/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterApplicationIsLoadedInjectionToken } from "@freelensapp/application";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import showApplicationWindowInjectable from "../../start-main-application/lens-window/show-application-window.injectable";
import electronAppInjectable from "../electron-app.injectable";

const setupMainWindowVisibilityAfterActivationInjectable = getInjectable({
  id: "setup-main-window-visibility-after-activation",

  instantiate: (di) => ({
    run: () => {
      const app = di.inject(electronAppInjectable);
      const showApplicationWindow = di.inject(showApplicationWindowInjectable);
      const logger = di.inject(loggerInjectionToken);

      app.on("activate", (_, windowIsVisible) => {
        logger.info("APP:ACTIVATE", { hasVisibleWindows: windowIsVisible });

        if (!windowIsVisible) {
          void showApplicationWindow();
        }
      });
    },
  }),

  // Not earlier: opening the window before show-initial-window does registers it twice, which fails the start-up
  injectionToken: afterApplicationIsLoadedInjectionToken,
});

export default setupMainWindowVisibilityAfterActivationInjectable;
