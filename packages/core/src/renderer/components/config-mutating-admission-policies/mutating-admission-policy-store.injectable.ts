/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  mutatingAdmissionPolicyApiInjectable,
  storesAndApisCanBeCreatedInjectionToken,
} from "@freelensapp/kube-api-specifics";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { kubeObjectStoreInjectionToken } from "../../../common/k8s-api/api-manager/kube-object-store-token";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import watchReconnectInjectable from "../../k8s/watch-reconnect/watch-reconnect.injectable";
import { MutatingAdmissionPolicyStore } from "./mutating-admission-policy-store";

const mutatingAdmissionPolicyStoreInjectable = getInjectable({
  id: "mutating-admission-policy-store",
  instantiate: (di) => {
    if (!di.inject(storesAndApisCanBeCreatedInjectionToken)) {
      throw new Error("mutatingAdmissionPolicyStore is only available in certain environments");
    }

    const api = di.inject(mutatingAdmissionPolicyApiInjectable);

    return new MutatingAdmissionPolicyStore(
      {
        context: di.inject(clusterFrameContextForNamespacedResourcesInjectable),
        watchReconnect: di.inject(watchReconnectInjectable),
        logger: di.inject(loggerInjectionToken),
      },
      api,
    );
  },
  injectionToken: kubeObjectStoreInjectionToken,
});

export default mutatingAdmissionPolicyStoreInjectable;
