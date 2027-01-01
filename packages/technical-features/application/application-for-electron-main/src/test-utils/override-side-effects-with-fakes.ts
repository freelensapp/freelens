/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import whenAppIsReadyInjectable from "../start-application/when-app-is-ready.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

export const overrideSideEffectsWithFakes = (di: DiContainer) => {
  di.override(whenAppIsReadyInjectable, () => () => Promise.resolve());
};
