/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { getInjectable } from "@ogre-tools/injectable";
import accessControlMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/user-management/resource-map/access-control-map-route.injectable";
import navigateToAccessControlMapInjectable from "../../../../common/front-end-routing/routes/cluster/user-management/resource-map/navigate-to-access-control-map.injectable";
import routeIsActiveInjectable from "../../../routes/route-is-active.injectable";
import userManagementSidebarItemInjectable from "../../user-management/user-management-sidebar-item.injectable";

const accessControlMapSidebarItemInjectable = getInjectable({
  id: "sidebar-item-access-control-map",

  instantiate: (di) => {
    const route = di.inject(accessControlMapRouteInjectable);

    return {
      parentId: userManagementSidebarItemInjectable.id,
      title: "Resource Map",
      onClick: di.inject(navigateToAccessControlMapInjectable),
      isActive: di.inject(routeIsActiveInjectable, route),
      isVisible: route.isEnabled,
      orderNumber: 5,
    };
  },

  injectionToken: sidebarItemInjectionToken,
});

export default accessControlMapSidebarItemInjectable;
