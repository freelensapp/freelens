/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import workloadsMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/workloads/resource-map/workloads-map-route.injectable";
import { routeSpecificComponentInjectionToken } from "../../../routes/route-specific-component-injection-token";
import { WorkloadsMap } from "./workloads-map";

const workloadsMapRouteComponentInjectable = getInjectable({
  id: "workloads-map-route-component",

  instantiate: (di) => ({
    route: di.inject(workloadsMapRouteInjectable),
    Component: WorkloadsMap,
  }),

  injectionToken: routeSpecificComponentInjectionToken,
});

export default workloadsMapRouteComponentInjectable;
