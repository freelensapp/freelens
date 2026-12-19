/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Ingress } from "@freelensapp/kube-object";
import { computedOr } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { shouldShowResourceInjectionToken } from "../../../../../../features/cluster/showing-kube-resources/common/allowed-resources-injection-token";
import { getKubeApiResourceOf } from "../../../../../rbac";
import { frontEndRouteInjectionToken } from "../../../../front-end-route-injection-token";

const resource = getKubeApiResourceOf(Ingress);

const ingressesRouteInjectable = getInjectable({
  id: "ingresses-route",

  instantiate: (di) => ({
    path: "/ingresses",
    clusterFrame: true,
    resource,
    isEnabled: computedOr(
      di.inject(shouldShowResourceInjectionToken, resource),
      // The group of Ingress before Kubernetes 1.22, which only the fallback of IngressApi reads.
      di.inject(shouldShowResourceInjectionToken, {
        apiName: "ingresses",
        group: "extensions",
      }),
    ),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default ingressesRouteInjectable;
