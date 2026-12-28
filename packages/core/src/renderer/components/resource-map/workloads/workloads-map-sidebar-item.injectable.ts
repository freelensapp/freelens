/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { getInjectable } from "@ogre-tools/injectable";
import navigateToWorkloadsMapInjectable from "../../../../common/front-end-routing/routes/cluster/workloads/resource-map/navigate-to-workloads-map.injectable";
import workloadsMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/workloads/resource-map/workloads-map-route.injectable";
import routeIsActiveInjectable from "../../../routes/route-is-active.injectable";
import workloadsSidebarItemInjectable from "../../workloads/workloads-sidebar-item.injectable";

const workloadsMapSidebarItemInjectable = getInjectable({
  id: "sidebar-item-workloads-map",

  instantiate: (di) => {
    const route = di.inject(workloadsMapRouteInjectable);

    return {
      parentId: workloadsSidebarItemInjectable.id,
      title: "Resource Map",
      onClick: di.inject(navigateToWorkloadsMapInjectable),
      isActive: di.inject(routeIsActiveInjectable, route),
      isVisible: route.isEnabled,
      orderNumber: 15,
    };
  },

  injectionToken: sidebarItemInjectionToken,
});

export default workloadsMapSidebarItemInjectable;
