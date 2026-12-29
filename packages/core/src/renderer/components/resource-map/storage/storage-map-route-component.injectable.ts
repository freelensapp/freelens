/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import storageMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/storage/resource-map/storage-map-route.injectable";
import { routeSpecificComponentInjectionToken } from "../../../routes/route-specific-component-injection-token";
import { StorageMap } from "./storage-map";

const storageMapRouteComponentInjectable = getInjectable({
  id: "storage-map-route-component",

  instantiate: (di) => ({
    route: di.inject(storageMapRouteInjectable),
    Component: StorageMap,
  }),

  injectionToken: routeSpecificComponentInjectionToken,
});

export default storageMapRouteComponentInjectable;
