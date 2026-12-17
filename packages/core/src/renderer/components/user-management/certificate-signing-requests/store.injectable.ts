/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  certificateSigningRequestApiInjectable,
  storesAndApisCanBeCreatedInjectionToken,
} from "@freelensapp/kube-api-specifics";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { kubeObjectStoreInjectionToken } from "../../../../common/k8s-api/api-manager/kube-object-store-token";
import clusterFrameContextForClusterScopedResourcesInjectable from "../../../cluster-frame-context/for-cluster-scoped-resources.injectable";
import watchReconnectInjectable from "../../../k8s/watch-reconnect/watch-reconnect.injectable";
import { CertificateSigningRequestStore } from "./store";

const certificateSigningRequestStoreInjectable = getInjectable({
  id: "certificate-signing-request-store",
  instantiate: (di) => {
    if (!di.inject(storesAndApisCanBeCreatedInjectionToken)) {
      throw new Error("certificateSigningRequestStore is only available in certain environments");
    }

    const api = di.inject(certificateSigningRequestApiInjectable);

    return new CertificateSigningRequestStore(
      {
        context: di.inject(clusterFrameContextForClusterScopedResourcesInjectable),
        watchReconnect: di.inject(watchReconnectInjectable),
        logger: di.inject(loggerInjectionToken),
      },
      api,
    );
  },
  injectionToken: kubeObjectStoreInjectionToken,
});

export default certificateSigningRequestStoreInjectable;
