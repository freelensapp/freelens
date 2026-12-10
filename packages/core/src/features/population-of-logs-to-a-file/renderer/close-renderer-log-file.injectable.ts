/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import ipcLogTransportInjectable from "./ipc-transport.injectable";

const closeRendererLogFileInjectable = getInjectable({
  id: "close-renderer-log-file",
  instantiate: (di) => {
    const ipcLogTransport = di.inject(ipcLogTransportInjectable);

    return () => {
      ipcLogTransport.close();
    };
  },
});

export default closeRendererLogFileInjectable;
