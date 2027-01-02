/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cpuUnitsToNumber, unitsToBytes } from "@freelensapp/utilities";
import { sum } from "es-toolkit";
import { sumContainerResources } from "../workloads-pods/sum-container-resources";

import type { Node } from "@freelensapp/kube-object";

import type { NodeStore } from "../nodes/store";
import type { PodStore } from "../workloads-pods/store";
import type { ClusterLastPoints } from "./cluster-capacity-cards";

/**
 * What the charts and the cards of the overview show of the nodes without any metrics: the capacity in the status of the
 * nodes, with the requests and limits of the pods on them. Without a pod store, which has to hold the pods of every
 * namespace, there is nothing of the pods.
 */
export function getCapacityLastPoints(
  nodes: Node[],
  podStore: Pick<PodStore, "getPodsByNode"> | undefined,
): ClusterLastPoints {
  // A count of pods is a quantity too: the API server writes 1000 of them as `1k`.
  const sumOfNodes = (field: "capacity" | "allocatable") => ({
    cpu: sum(nodes.map((node) => cpuUnitsToNumber(node.status?.[field]?.cpu ?? "") ?? 0)),
    memory: sum(nodes.map((node) => unitsToBytes(node.status?.[field]?.memory ?? "") || 0)),
    pods: sum(nodes.map((node) => cpuUnitsToNumber(node.status?.[field]?.pods ?? "") ?? 0)),
  });
  const capacity = sumOfNodes("capacity");
  const allocatable = sumOfNodes("allocatable");

  const lastPoints: ClusterLastPoints = {
    cpuCapacity: capacity.cpu,
    cpuAllocatableCapacity: allocatable.cpu,
    memoryCapacity: capacity.memory,
    memoryAllocatableCapacity: allocatable.memory,
  };

  if (!podStore) {
    return lastPoints;
  }

  const pods = nodes
    .flatMap((node) => podStore.getPodsByNode(node.getName()))
    .filter((pod) => pod.getStatusPhase() !== "Succeeded" && pod.getStatusPhase() !== "Failed");
  const requests = sumContainerResources(pods, "requests");
  const limits = sumContainerResources(pods, "limits");

  return {
    ...lastPoints,
    cpuRequests: requests.cpu,
    cpuLimits: limits.cpu,
    memoryRequests: requests.memory,
    memoryLimits: limits.memory,
    podUsage: pods.filter((pod) => pod.getStatusPhase() === "Running").length,
    podCapacity: capacity.pods,
    podAllocatableCapacity: allocatable.pods,
  };
}

/**
 * What the charts and the cards of the overview show of the nodes, without Prometheus: the usage that Metrics Server
 * reports, with the capacity of the nodes and what their pods request.
 */
export function getMetricsServerLastPoints(
  nodes: Node[],
  nodeStore: Pick<NodeStore, "getNodeKubeMetrics">,
  podStore: Pick<PodStore, "getPodsByNode"> | undefined,
): ClusterLastPoints {
  const usages = nodes.map((node) => nodeStore.getNodeKubeMetrics(node));

  return {
    ...getCapacityLastPoints(nodes, podStore),
    cpuUsage: sum(usages.map(({ cpu }) => cpu)),
    memoryUsage: sum(usages.map(({ memory }) => memory)),
  };
}
