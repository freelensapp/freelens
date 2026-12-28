/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { PersistentVolumeClaim } from "@freelensapp/kube-object";
import { getInjectable } from "@ogre-tools/injectable";
import { shouldShowResourceInjectionToken } from "../../../../../../features/cluster/showing-kube-resources/common/allowed-resources-injection-token";
import { getKubeApiResourceOf } from "../../../../../rbac";
import { frontEndRouteInjectionToken } from "../../../../front-end-route-injection-token";

const storageMapRouteInjectable = getInjectable({
  id: "storage-map-route",

  instantiate: (di) => ({
    path: "/storage-map",
    clusterFrame: true,
    isEnabled: di.inject(shouldShowResourceInjectionToken, getKubeApiResourceOf(PersistentVolumeClaim)),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default storageMapRouteInjectable;
