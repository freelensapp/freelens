/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { AddressBoundSecrets } from "../../../address-bound-secrets/main/address-bound-secrets";
import createCredentialsStoreInjectable from "../../../extension-credentials/main/create-credentials-store.injectable";
import { parseExternalPrometheusUrl } from "../common/parse-external-url";

/** The token or the password for the external URL of the Prometheus of each cluster, bound to the origin of the URL. */
const externalPrometheusSecretsInjectable = getInjectable({
  id: "external-prometheus-secrets",
  instantiate: (di) =>
    new AddressBoundSecrets({
      store: di.inject(createCredentialsStoreInjectable)("external-prometheus-secrets"),
      key: "secret",
      bindingOf: (externalUrl) => parseExternalPrometheusUrl(externalUrl).origin,
      assertSecret: (secret) => {
        // A header cannot carry anything else, and the error of `fetch` would quote the value.
        if (typeof secret !== "string" || !/^[\x20-\x7e]+$/.test(secret)) {
          throw new TypeError("The token or password must be printable ASCII characters");
        }
      },
    }),
});

export default externalPrometheusSecretsInjectable;
