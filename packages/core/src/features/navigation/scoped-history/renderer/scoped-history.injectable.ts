/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { matchPath, observableHistoryInjectionToken } from "@freelensapp/routing";
import { getInjectable } from "@ogre-tools/injectable";
import clusterViewRouteInjectable from "../../../../common/front-end-routing/routes/cluster-view/cluster-view-route.injectable";
import frameClusterIdInjectable from "./frame-cluster-id.injectable";
import { ScopedHistory } from "./scoped-history";

const scopedHistoryInjectable = getInjectable({
  id: "scoped-history",

  instantiate: (di) => {
    const observableHistory = di.inject(observableHistoryInjectionToken);
    const frameClusterId = di.inject(frameClusterIdInjectable);

    if (frameClusterId !== null) {
      return new ScopedHistory(observableHistory, () => true);
    }

    // The root frame never steps into the view of a cluster.
    const clusterViewRoute = di.inject(clusterViewRouteInjectable);

    return new ScopedHistory(
      observableHistory,
      (location) => !matchPath(location.pathname, { path: clusterViewRoute.path }),
    );
  },
});

export default scopedHistoryInjectable;
