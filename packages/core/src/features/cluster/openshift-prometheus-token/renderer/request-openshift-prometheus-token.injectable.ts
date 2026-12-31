/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { openShiftPrometheusTokenChannel } from "../common/channel";

import type { SecretResponse } from "../../../address-bound-secrets/common/secret-status";
import type { OpenShiftPrometheusTokenRequest } from "../common/channel";

export type RequestOpenShiftPrometheusToken = (request: OpenShiftPrometheusTokenRequest) => Promise<SecretResponse>;

const requestOpenShiftPrometheusTokenInjectable = getInjectable({
  id: "request-openshift-prometheus-token",
  instantiate: (di): RequestOpenShiftPrometheusToken => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(openShiftPrometheusTokenChannel, request);
  },
});

export default requestOpenShiftPrometheusTokenInjectable;
