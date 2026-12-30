/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import clustersStateInjectable from "../../storage/common/state.injectable";
import { externalPrometheusSecretChannel } from "../common/channel";
import externalPrometheusSecretsInjectable from "./external-prometheus-secrets.injectable";

import type { ExternalPrometheusSecretRequest, ExternalPrometheusSecretStatus } from "../common/channel";

const externalPrometheusSecretListenerInjectable = getRequestChannelListenerInjectable({
  id: "external-prometheus-secret-listener",
  channel: externalPrometheusSecretChannel,
  getHandler: (di) => {
    const secrets = di.inject(externalPrometheusSecretsInjectable);
    const clustersState = di.inject(clustersStateInjectable);

    const perform = async (request: ExternalPrometheusSecretRequest): Promise<ExternalPrometheusSecretStatus> => {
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

          return { isAvailable: true, isStored: false };
      }
    };

    return async (request) => {
      try {
        return { status: "fulfilled", ...(await perform(request)) };
      } catch (error) {
        return { status: "rejected", message: error instanceof Error ? error.message : String(error) };
      }
    };
  },
});

export default externalPrometheusSecretListenerInjectable;
