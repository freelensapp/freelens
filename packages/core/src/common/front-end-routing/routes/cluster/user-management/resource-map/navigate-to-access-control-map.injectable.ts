/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { navigateToRouteInjectionToken } from "../../../../navigate-to-route-injection-token";
import accessControlMapRouteInjectable from "./access-control-map-route.injectable";

const navigateToAccessControlMapInjectable = getInjectable({
  id: "navigate-to-access-control-map",

  instantiate: (di) => {
    const navigateToRoute = di.inject(navigateToRouteInjectionToken);
    const route = di.inject(accessControlMapRouteInjectable);

    return () => navigateToRoute(route);
  },
});

export default navigateToAccessControlMapInjectable;
