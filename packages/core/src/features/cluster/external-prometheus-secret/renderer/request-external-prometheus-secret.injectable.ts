/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { externalPrometheusSecretChannel } from "../common/channel";

import type { SecretResponse } from "../../../address-bound-secrets/common/secret-status";
import type { ExternalPrometheusSecretRequest } from "../common/channel";

export type RequestExternalPrometheusSecret = (request: ExternalPrometheusSecretRequest) => Promise<SecretResponse>;

const requestExternalPrometheusSecretInjectable = getInjectable({
  id: "request-external-prometheus-secret",
  instantiate: (di): RequestExternalPrometheusSecret => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(externalPrometheusSecretChannel, request);
  },
});

export default requestExternalPrometheusSecretInjectable;
