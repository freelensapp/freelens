/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computedInjectManyInjectionToken } from "@ogre-tools/injectable-extension-for-mobx";
import { computed } from "mobx";
import { extensionDockTabKindInjectionToken } from "./extension-dock-tab-kind-injection-token";

/**
 * The kinds of dock tabs of the extensions that are enabled for the cluster frame.
 */
const extensionDockTabKindsInjectable = getInjectable({
  id: "extension-dock-tab-kinds",

  instantiate: (di) => {
    const kinds = di.inject(computedInjectManyInjectionToken)(extensionDockTabKindInjectionToken);

    return computed(() => kinds.get().filter(({ enabled }) => enabled.get()));
  },
});

export default extensionDockTabKindsInjectable;
