/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { getInjectable } from "@ogre-tools/injectable";
import { pathImplementationInjectionToken } from "../../common/path/path-implementation-injection-token";

/**
 * Main uses `node:path` of its own platform, as before the renderer got a copy
 * of it.
 */
const nodePathImplementationInjectable = getInjectable({
  id: "node-path-implementation",
  instantiate: () => path,
  injectionToken: pathImplementationInjectionToken,

  // This causes side effect e.g. Windows uses different separator than e.g. linux
  causesSideEffects: true,
});

export default nodePathImplementationInjectable;
