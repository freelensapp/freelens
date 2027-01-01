/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getFeature } from "@freelensapp/feature-core";
import { messagingFeature } from "../actual/feature";
import { registerInjectables } from "./register-injectables";

export const messagingFeatureForUnitTesting = getFeature({
  id: "messaging-for-unit-testing",

  dependencies: [messagingFeature],

  register: (di) => {
    registerInjectables(di);
  },
});
