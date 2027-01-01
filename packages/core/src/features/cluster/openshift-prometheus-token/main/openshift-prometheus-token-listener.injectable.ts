/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { respondWithSecretStatus } from "../../../address-bound-secrets/main/address-bound-secrets";
import clustersStateInjectable from "../../storage/common/state.injectable";
import { openShiftPrometheusTokenChannel } from "../common/channel";
import openShiftPrometheusTokensInjectable from "./openshift-prometheus-tokens.injectable";

const openShiftPrometheusTokenListenerInjectable = getRequestChannelListenerInjectable({
  id: "openshift-prometheus-token-listener",
  channel: openShiftPrometheusTokenChannel,
  getHandler: (di) => {
    const tokens = di.inject(openShiftPrometheusTokensInjectable);
    const clustersState = di.inject(clustersStateInjectable);

    return (request) =>
      respondWithSecretStatus(async () => {
        if (!clustersState.has(request.clusterId)) {
          throw new Error("Unknown cluster");
        }

        switch (request.operation) {
          case "status":
            return tokens.getStatus(request.clusterId, request.directUrl);
          case "set":
            await tokens.set(request.clusterId, request.directUrl, request.token);

            return { isAvailable: true, isStored: true };
          case "delete":
            await tokens.delete(request.clusterId);

            return { isAvailable: await tokens.isAvailable(), isStored: false };
        }
      });
  },
});

export default openShiftPrometheusTokenListenerInjectable;
