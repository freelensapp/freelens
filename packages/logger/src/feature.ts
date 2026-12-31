/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getFeature } from "@freelensapp/feature-core";
import { registerInjectables } from "./register-injectables";
export const loggerFeature = getFeature({
  id: "logger-feature",

  register: (di) => {
    registerInjectables(di);
  },
});
