/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Node } from "@freelensapp/kube-object";
import { getInjectable } from "@ogre-tools/injectable";
import { shouldShowResourceInjectionToken } from "../../../../../features/cluster/showing-kube-resources/common/allowed-resources-injection-token";
import { getKubeApiResourceOf } from "../../../../rbac";
import { frontEndRouteInjectionToken } from "../../../front-end-route-injection-token";

const clusterOverviewRouteInjectable = getInjectable({
  id: "cluster-overview-route",

  instantiate: (di) => ({
    path: "/overview",
    clusterFrame: true,
    isEnabled: di.inject(shouldShowResourceInjectionToken, getKubeApiResourceOf(Node)),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default clusterOverviewRouteInjectable;
