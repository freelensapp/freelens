/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { posix, win32 } from "../../common/path/node-path-copy";
import { pathImplementationInjectionToken } from "../../common/path/path-implementation-injection-token";
import platformInjectable from "../../common/vars/platform.injectable";

/**
 * The renderer gets no Node, so it uses the copy of Node's `path` module, in
 * the variant `node:path` has on its platform.
 */
const copiedPathImplementationInjectable = getInjectable({
  id: "copied-path-implementation",
  instantiate: (di) => (di.inject(platformInjectable) === "win32" ? win32 : posix),
  injectionToken: pathImplementationInjectionToken,
});

export default copiedPathImplementationInjectable;
