/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { pathImplementationInjectionToken } from "./path-implementation-injection-token";

export type JoinPaths = (...args: string[]) => string;

const joinPathsInjectable = getInjectable({
  id: "join-paths",
  instantiate: (di): JoinPaths => di.inject(pathImplementationInjectionToken).join,
});

export default joinPathsInjectable;
