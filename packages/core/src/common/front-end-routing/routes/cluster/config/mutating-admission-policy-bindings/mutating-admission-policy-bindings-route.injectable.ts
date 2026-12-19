/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MutatingAdmissionPolicyBinding } from "@freelensapp/kube-object";
import { getInjectable } from "@ogre-tools/injectable";
import { shouldShowResourceInjectionToken } from "../../../../../../features/cluster/showing-kube-resources/common/allowed-resources-injection-token";
import { getKubeApiResourceOf } from "../../../../../rbac";
import { frontEndRouteInjectionToken } from "../../../../front-end-route-injection-token";

const resource = getKubeApiResourceOf(MutatingAdmissionPolicyBinding);

const mutatingAdmissionPolicyBindingsRouteInjectable = getInjectable({
  id: "mutatingadmissionpolicybindings",

  instantiate: (di) => ({
    path: "/mutatingadmissionpolicybindings",
    clusterFrame: true,
    resource,
    isEnabled: di.inject(shouldShowResourceInjectionToken, resource),
  }),

  injectionToken: frontEndRouteInjectionToken,
});

export default mutatingAdmissionPolicyBindingsRouteInjectable;
