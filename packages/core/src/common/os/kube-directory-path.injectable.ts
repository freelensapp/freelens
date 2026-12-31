/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import userDirectoryPathsStateInjectable from "./user-directory-paths-state.injectable";

const kubeDirectoryPathInjectable = getInjectable({
  id: "kube-directory-path",
  instantiate: (di) => di.inject(userDirectoryPathsStateInjectable).get().kube,
});

export default kubeDirectoryPathInjectable;
