/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { shouldShowResourceInjectionToken } from "../../../../../../features/cluster/showing-kube-resources/common/allowed-resources-injection-token";
import { frontEndRouteInjectionToken } from "../../../../front-end-route-injection-token";

const certificateSigningRequestsRouteInjectable = getInjectable({
  id: "certificate-signing-requests-route",

  instantiate: (di) => ({
    path: "/certificate-signing-requests",
    clusterFrame: true,
    isEnabled: di.inject(shouldShowResourceInjectionToken, {
      apiName: "certificatesigningrequests",
      group: "certificates.k8s.io",
    }),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default certificateSigningRequestsRouteInjectable;
