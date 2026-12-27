/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { navigateToRouteInjectionToken } from "../../../../navigate-to-route-injection-token";
import workloadsMapRouteInjectable from "./workloads-map-route.injectable";

const navigateToWorkloadsMapInjectable = getInjectable({
  id: "navigate-to-workloads-map",

  instantiate: (di) => {
    const navigateToRoute = di.inject(navigateToRouteInjectionToken);
    const route = di.inject(workloadsMapRouteInjectable);

    return () => navigateToRoute(route);
  },
});

export default navigateToWorkloadsMapInjectable;
