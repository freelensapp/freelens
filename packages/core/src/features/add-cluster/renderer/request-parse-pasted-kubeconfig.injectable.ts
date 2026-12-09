/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { parsePastedKubeconfigChannel } from "../common/channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestParsePastedKubeconfig = ChannelRequester<typeof parsePastedKubeconfigChannel>;

const requestParsePastedKubeconfigInjectable = getInjectable({
  id: "request-parse-pasted-kubeconfig",
  instantiate: (di): RequestParsePastedKubeconfig => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (content) => requestFromChannel(parsePastedKubeconfigChannel, content);
  },
});

export default requestParsePastedKubeconfigInjectable;
