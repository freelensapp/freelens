/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeApplicationIsLoadingInjectionToken } from "@freelensapp/application";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import clustersStateInjectable from "../../storage/common/state.injectable";
import initClusterStoreInjectable from "../../storage/main/init.injectable";
import { originOfDirectUrl } from "../common/origin-of-direct-url";
import openShiftPrometheusTokensInjectable from "./openshift-prometheus-tokens.injectable";

import type { Cluster } from "../../../../common/cluster/cluster";

/**
 * Moves the tokens that are still in clear text in the settings of the clusters to the encrypted storage. A token that
 * cannot be moved stays in the settings, where it keeps working, and is tried again on the next start.
 */
const moveOpenShiftPrometheusTokensInjectable = getInjectable({
  id: "move-openshift-prometheus-tokens",

  instantiate: (di) => ({
    run: async () => {
      const logger = di.inject(loggerInjectionToken);
      const tokens = di.inject(openShiftPrometheusTokensInjectable);
      const clusters = [...di.inject(clustersStateInjectable).values()].filter(
        ({ preferences: { prometheus } }) => prometheus?.bearerToken && originOfDirectUrl(prometheus.directUrl),
      );

      // The secret store of the system is asked only when there is something to move.
      if (clusters.length === 0) {
        return;
      }

      const move = async (cluster: Cluster) => {
        const { directUrl = "", bearerToken = "" } = cluster.preferences.prometheus ?? {};

        await tokens.moveIn(cluster.id, directUrl, bearerToken.trim());

        runInAction(() => {
          const { prometheus } = cluster.preferences;

          if (prometheus?.bearerToken === bearerToken) {
            cluster.preferences.prometheus = { ...prometheus, bearerToken: undefined };
          }
        });
      };

      try {
        if (!(await tokens.isAvailable())) {
          logger.warn(
            "[OPENSHIFT-PROMETHEUS-TOKEN]: the system has no secret store, so the stored tokens stay in the settings, not encrypted",
          );

          return;
        }
      } catch (error) {
        logger.warn(`[OPENSHIFT-PROMETHEUS-TOKEN]: could not ask for the secret store of the system: ${error}`);

        return;
      }

      for (const cluster of clusters) {
        try {
          await move(cluster);
          logger.info(`[OPENSHIFT-PROMETHEUS-TOKEN]: moved the token of ${cluster.id} to the encrypted storage`);
        } catch (error) {
          logger.warn(
            `[OPENSHIFT-PROMETHEUS-TOKEN]: could not move the token of ${cluster.id}, which stays in the settings: ${error}`,
          );
        }
      }
    },
    runAfter: initClusterStoreInjectable,
  }),

  injectionToken: beforeApplicationIsLoadingInjectionToken,
});

export default moveOpenShiftPrometheusTokensInjectable;
