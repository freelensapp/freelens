/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import createCredentialsStoreInjectable from "../../../extension-credentials/main/create-credentials-store.injectable";
import { ExternalPrometheusSecrets } from "./external-prometheus-secrets";

const externalPrometheusSecretsInjectable = getInjectable({
  id: "external-prometheus-secrets",
  instantiate: (di) =>
    new ExternalPrometheusSecrets(di.inject(createCredentialsStoreInjectable)("cluster-credentials")),
});

export default externalPrometheusSecretsInjectable;
