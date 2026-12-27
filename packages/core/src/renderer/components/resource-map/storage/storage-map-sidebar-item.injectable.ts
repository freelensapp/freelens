/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sidebarItemInjectionToken } from "@freelensapp/cluster-sidebar";
import { getInjectable } from "@ogre-tools/injectable";
import navigateToStorageMapInjectable from "../../../../common/front-end-routing/routes/cluster/storage/resource-map/navigate-to-storage-map.injectable";
import storageMapRouteInjectable from "../../../../common/front-end-routing/routes/cluster/storage/resource-map/storage-map-route.injectable";
import routeIsActiveInjectable from "../../../routes/route-is-active.injectable";
import storageSidebarItemInjectable from "../../storage/storage-sidebar-item.injectable";

const storageMapSidebarItemInjectable = getInjectable({
  id: "sidebar-item-storage-map",

  instantiate: (di) => {
    const route = di.inject(storageMapRouteInjectable);

    return {
      parentId: storageSidebarItemInjectable.id,
      title: "Resource Map",
      onClick: di.inject(navigateToStorageMapInjectable),
      isActive: di.inject(routeIsActiveInjectable, route),
      isVisible: route.isEnabled,
      orderNumber: 5,
    };
  },

  injectionToken: sidebarItemInjectionToken,
});

export default storageMapSidebarItemInjectable;
