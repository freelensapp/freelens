/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { proxyPasswordChannel } from "../common/channel";

import type { SecretResponse } from "../../address-bound-secrets/common/secret-status";
import type { ProxyPasswordRequest } from "../common/channel";

export type RequestProxyPassword = (request: ProxyPasswordRequest) => Promise<SecretResponse>;

const requestProxyPasswordInjectable = getInjectable({
  id: "request-proxy-password",
  instantiate: (di): RequestProxyPassword => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(proxyPasswordChannel, request);
  },
});

export default requestProxyPasswordInjectable;
