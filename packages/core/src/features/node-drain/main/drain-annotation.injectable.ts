/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { NodeApi } from "@freelensapp/kube-api";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import createKubeApiInjectable from "../../../common/k8s-api/create-kube-api.injectable";
import createKubeJsonApiForClusterInjectable from "../../../common/k8s-api/create-kube-json-api-for-cluster.injectable";
import { installationIdInitializable } from "../../installation-id/common/token";
import { drainingInstallation, nodeDrainAnnotation } from "../common/node-drain";
import nodeDrainsInjectable, { nodeDrainKey } from "./node-drains.injectable";

import type { Cluster } from "../../../common/cluster/cluster";

export interface DrainAnnotation {
  /**
   * The installation that drains the node, if any.
   */
  owner(cluster: Cluster, node: string): Promise<string | undefined>;
  /**
   * Cordons the node and marks it as drained by this installation.
   */
  mark(cluster: Cluster, node: string): Promise<void>;
  /**
   * Removes the mark of this installation, and never the mark of another one. The node stays
   * cordoned, as after `kubectl drain`.
   */
  unmark(cluster: Cluster, node: string): Promise<void>;
  /**
   * Removes the marks of this installation that no drain of this run stands behind: Freelens was
   * killed before it could remove them.
   */
  unmarkStale(cluster: Cluster): Promise<void>;
}

// A JSON pointer escapes "/" as "~1".
const annotationPath = `/metadata/annotations/${nodeDrainAnnotation.replace("/", "~1")}`;

const drainAnnotationInjectable = getInjectable({
  id: "node-drain-annotation",
  instantiate: (di): DrainAnnotation => {
    const createKubeApi = di.inject(createKubeApiInjectable);
    const createKubeJsonApiForCluster = di.inject(createKubeJsonApiForClusterInjectable);
    const nodeDrains = di.inject(nodeDrainsInjectable);
    const logger = di.inject(loggerInjectionToken);
    const installationId = () => di.inject(installationIdInitializable.stateToken);
    const nodeApiFor = (cluster: Cluster) =>
      createKubeApi(NodeApi, { request: createKubeJsonApiForCluster(cluster.id) });

    const unmark = async (cluster: Cluster, node: string) => {
      try {
        // The test makes the removal fail, rather than remove the mark of another installation
        // that has set it in the meantime.
        await nodeApiFor(cluster).patch(
          { name: node },
          [
            { op: "test", path: annotationPath, value: installationId() },
            { op: "remove", path: annotationPath },
          ],
          "json",
        );
      } catch (error) {
        logger.info(`[NODE-DRAIN]: did not remove the drain mark of ${node}: ${error}`);
      }
    };

    return {
      owner: async (cluster, node) => {
        const object = await nodeApiFor(cluster).get({ name: node });

        return object ? drainingInstallation(object) : undefined;
      },
      mark: async (cluster, node) => {
        await nodeApiFor(cluster).patch(
          { name: node },
          { metadata: { annotations: { [nodeDrainAnnotation]: installationId() } }, spec: { unschedulable: true } },
          "merge",
        );
      },
      unmark,
      unmarkStale: async (cluster) => {
        const nodes = (await nodeApiFor(cluster).list()) ?? [];

        await Promise.all(
          nodes
            .filter((node) => drainingInstallation(node) === installationId())
            .filter((node) => !nodeDrains.running.has(nodeDrainKey(cluster.id, node.getName())))
            .map((node) => unmark(cluster, node.getName())),
        );
      },
    };
  },
});

export default drainAnnotationInjectable;
