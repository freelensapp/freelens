/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import networkMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/network/resource-map/network-map-route.injectable";
import { routeSpecificComponentInjectionToken } from "../../../routes/route-specific-component-injection-token";
import { NetworkMap } from "./network-map";

const networkMapRouteComponentInjectable = getInjectable({
  id: "network-map-route-component",

  instantiate: (di) => ({
    route: di.inject(networkMapRouteInjectable),
    Component: NetworkMap,
  }),

  injectionToken: routeSpecificComponentInjectionToken,
});

export default networkMapRouteComponentInjectable;
