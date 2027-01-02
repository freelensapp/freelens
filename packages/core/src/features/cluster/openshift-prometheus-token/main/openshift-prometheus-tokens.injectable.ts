/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { AddressBoundSecrets } from "../../../address-bound-secrets/main/address-bound-secrets";
import createCredentialsStoreInjectable from "../../../extension-credentials/main/create-credentials-store.injectable";
import { originOfDirectUrl } from "../common/origin-of-direct-url";

/** The bearer token of the Prometheus of each OpenShift cluster, bound to the origin of its direct URL. */
const openShiftPrometheusTokensInjectable = getInjectable({
  id: "openshift-prometheus-tokens",
  instantiate: (di) =>
    new AddressBoundSecrets({
      store: di.inject(createCredentialsStoreInjectable)("openshift-prometheus-tokens"),
      key: "bearer-token",
      bindingOf: (directUrl) => {
        const origin = originOfDirectUrl(directUrl);

        if (!origin) {
          throw new Error("The URL of Prometheus is not a valid http:// or https:// URL");
        }

        return origin;
      },
      assertSecret: (token) => {
        // A header cannot carry anything else, and the error of `fetch` would quote the value.
        if (typeof token !== "string" || !/^[\x20-\x7e]+$/.test(token)) {
          throw new TypeError("The token must be printable ASCII characters");
        }
      },
    }),
});

export default openShiftPrometheusTokensInjectable;
