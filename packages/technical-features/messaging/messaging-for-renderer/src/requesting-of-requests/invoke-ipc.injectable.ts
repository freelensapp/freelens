/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import ipcRendererInjectable from "../ipc/ipc-renderer.injectable";

const invokeIpcInjectable = getInjectable({
  id: "invoke-ipc",

  instantiate: (di) => di.inject(ipcRendererInjectable).invoke,
});

export default invokeIpcInjectable;
