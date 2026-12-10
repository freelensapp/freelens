/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import userDirectoryPathsStateInjectable from "./user-directory-paths-state.injectable";

const homeDirectoryPathInjectable = getInjectable({
  id: "home-directory-path",
  instantiate: (di) => di.inject(userDirectoryPathsStateInjectable).get().home,
});

export default homeDirectoryPathInjectable;
