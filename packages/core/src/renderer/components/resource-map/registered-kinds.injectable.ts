/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { computedInjectManyInjectionToken } from "@ogre-tools/injectable-extension-for-mobx";
import { computed } from "mobx";
import { extensionResourceMapInjectionToken } from "./extension-resource-map-injection-token";

import type { ResourceMapSection } from "./registration";

/** The kinds that the enabled extensions add to the map of a section, in the order of their registrations. */
const registeredResourceMapKindsInjectable = getInjectable({
  id: "registered-resource-map-kinds",

  instantiate: (di, section: ResourceMapSection) => {
    const registrations = di.inject(computedInjectManyInjectionToken)(extensionResourceMapInjectionToken);

    return computed(() =>
      registrations
        .get()
        .filter(({ maps, enabled }) => maps.includes(section) && enabled.get())
        .flatMap(({ kinds }) => kinds),
    );
  },

  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, section: ResourceMapSection) => section,
  }),
});

export default registeredResourceMapKindsInjectable;
