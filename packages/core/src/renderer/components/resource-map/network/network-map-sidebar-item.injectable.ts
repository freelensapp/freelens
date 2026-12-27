/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { getInjectable } from "@ogre-tools/injectable";
import navigateToNetworkMapInjectable from "../../../../common/front-end-routing/routes/cluster/network/resource-map/navigate-to-network-map.injectable";
import networkMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/network/resource-map/network-map-route.injectable";
import routeIsActiveInjectable from "../../../routes/route-is-active.injectable";
import networkSidebarItemInjectable from "../../network/network-sidebar-item.injectable";

const networkMapSidebarItemInjectable = getInjectable({
  id: "sidebar-item-network-map",

  instantiate: (di) => {
    const route = di.inject(networkMapRouteInjectable);

    return {
      parentId: networkSidebarItemInjectable.id,
      title: "Resource Map",
      onClick: di.inject(navigateToNetworkMapInjectable),
      isActive: di.inject(routeIsActiveInjectable, route),
      isVisible: route.isEnabled,
      orderNumber: 5,
    };
  },

  injectionToken: sidebarItemInjectionToken,
});

export default networkMapSidebarItemInjectable;
