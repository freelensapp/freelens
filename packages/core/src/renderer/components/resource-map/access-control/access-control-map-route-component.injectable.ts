/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import accessControlMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/user-management/resource-map/access-control-map-route.injectable";
import { routeSpecificComponentInjectionToken } from "../../../routes/route-specific-component-injection-token";
import { AccessControlMap } from "./access-control-map";

const accessControlMapRouteComponentInjectable = getInjectable({
  id: "access-control-map-route-component",

  instantiate: (di) => ({
    route: di.inject(accessControlMapRouteInjectable),
    Component: AccessControlMap,
  }),

  injectionToken: routeSpecificComponentInjectionToken,
});

export default accessControlMapRouteComponentInjectable;
