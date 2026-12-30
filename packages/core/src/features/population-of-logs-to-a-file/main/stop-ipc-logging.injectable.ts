/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { afterQuitOfFrontEndInjectionToken } from "../../../main/start-main-application/runnable-tokens/phases";
import frameLogFilesInjectable from "./frame-log-files.injectable";

const stopIpcLoggingInjectable = getInjectable({
  id: "stop-ipc-logging",

  instantiate: (di) => {
    const frameLogFiles = di.inject(frameLogFilesInjectable);

    return {
      run: () => {
        frameLogFiles.closeAll();

        return undefined;
      },
    };
  },

  injectionToken: afterQuitOfFrontEndInjectionToken,
});

export default stopIpcLoggingInjectable;
