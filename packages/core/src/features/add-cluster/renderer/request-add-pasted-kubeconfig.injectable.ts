/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { addPastedKubeconfigChannel } from "../common/channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestAddPastedKubeconfig = ChannelRequester<typeof addPastedKubeconfigChannel>;

const requestAddPastedKubeconfigInjectable = getInjectable({
  id: "request-add-pasted-kubeconfig",
  instantiate: (di): RequestAddPastedKubeconfig => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (content) => requestFromChannel(addPastedKubeconfigChannel, content);
  },
});

export default requestAddPastedKubeconfigInjectable;
