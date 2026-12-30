/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { navigateToRouteInjectionToken } from "../../../../navigate-to-route-injection-token";
import networkMapRouteInjectable from "./network-map-route.injectable";

const navigateToNetworkMapInjectable = getInjectable({
  id: "navigate-to-network-map",

  instantiate: (di) => {
    const navigateToRoute = di.inject(navigateToRouteInjectionToken);
    const route = di.inject(networkMapRouteInjectable);

    return () => navigateToRoute(route);
  },
});

export default navigateToNetworkMapInjectable;
