/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { respondWithSecretStatus } from "../../../address-bound-secrets/main/address-bound-secrets";
import clustersStateInjectable from "../../storage/common/state.injectable";
import { externalPrometheusSecretChannel } from "../common/channel";
import externalPrometheusSecretsInjectable from "./external-prometheus-secrets.injectable";

const externalPrometheusSecretListenerInjectable = getRequestChannelListenerInjectable({
  id: "external-prometheus-secret-listener",
  channel: externalPrometheusSecretChannel,
  getHandler: (di) => {
    const secrets = di.inject(externalPrometheusSecretsInjectable);
    const clustersState = di.inject(clustersStateInjectable);

    return (request) =>
      respondWithSecretStatus(async () => {
        if (!clustersState.has(request.clusterId)) {
          throw new Error("Unknown cluster");
        }

        switch (request.operation) {
          case "status":
            return secrets.getStatus(request.clusterId, request.externalUrl);
          case "set":
            await secrets.set(request.clusterId, request.externalUrl, request.secret);

            return { isAvailable: true, isStored: true };
          case "delete":
            await secrets.delete(request.clusterId);

            return { isAvailable: await secrets.isAvailable(), isStored: false };
        }
      });
  },
});

export default externalPrometheusSecretListenerInjectable;
