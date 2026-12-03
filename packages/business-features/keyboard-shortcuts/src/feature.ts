/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getFeature } from "@freelensapp/feature-core";
import { reactApplicationFeature } from "@freelensapp/react-application";
import { registerInjectables } from "./register-injectables";
export const keyboardShortcutsFeature = getFeature({
  id: "keyboard-shortcuts",

  register: (di) => {
    registerInjectables(di);
  },

  dependencies: [reactApplicationFeature],
});
