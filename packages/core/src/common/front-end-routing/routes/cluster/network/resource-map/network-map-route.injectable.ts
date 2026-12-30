/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Service } from "@freelensapp/kube-object";
import { getInjectable } from "@ogre-tools/injectable";
import { shouldShowResourceInjectionToken } from "../../../../../../features/cluster/showing-kube-resources/common/allowed-resources-injection-token";
import { getKubeApiResourceOf } from "../../../../../rbac";
import { frontEndRouteInjectionToken } from "../../../../front-end-route-injection-token";

const networkMapRouteInjectable = getInjectable({
  id: "network-map-route",

  instantiate: (di) => ({
    path: "/network-map",
    clusterFrame: true,
    isEnabled: di.inject(shouldShowResourceInjectionToken, getKubeApiResourceOf(Service)),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default networkMapRouteInjectable;
