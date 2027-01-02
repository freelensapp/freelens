/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import requestMetricsInjectable from "./request-metrics.injectable";

import type { Container, ContainerWithType, EphemeralContainerWithType, Pod } from "@freelensapp/kube-object";

import type { MetricData } from "../metrics.api";

export interface PodMetricData {
  cpuUsage: MetricData;
  memoryUsage: MetricData;
  fsUsage: MetricData;
  fsWrites: MetricData;
  fsReads: MetricData;
  networkReceive: MetricData;
  networkTransmit: MetricData;
  cpuRequests: MetricData;
  cpuLimits: MetricData;
  memoryRequests: MetricData;
  memoryLimits: MetricData;
}

type PodMetricKey = keyof PodMetricData;

export type RequestPodMetrics = (
  pods: Pod[],
  namespace: string,
  container?: Container | ContainerWithType | EphemeralContainerWithType,
  selector?: string,
  opts?: { start?: number; end?: number; range?: number; signal?: AbortSignal; metrics?: PodMetricKey[] },
) => Promise<Partial<PodMetricData>>;

const requestPodMetricsInjectable = getInjectable({
  id: "request-pod-metrics",
  instantiate: (di): RequestPodMetrics => {
    const requestMetrics = di.inject(requestMetricsInjectable);

    return (pods, namespace, container, selector = "pod, namespace", timeOpts = {}) => {
      const podSelector = pods.map((pod) => pod.getName()).join("|");
      const opts = {
        category: "pods",
        pods: podSelector,
        container: container?.name,
        namespace,
        selector,
        // kube-state-metrics keeps the resources of init containers (e.g. native sidecars) in their own
        // series, so the providers need to know which kind of container the metrics are for.
        ...(container && "type" in container ? { containerType: container.type } : {}),
      };
      const {
        metrics = [
          "cpuUsage",
          "cpuRequests",
          "cpuLimits",
          "memoryUsage",
          "memoryRequests",
          "memoryLimits",
          "fsUsage",
          "fsWrites",
          "fsReads",
          "networkReceive",
          "networkTransmit",
        ],
        ...timeRangeOpts
      } = timeOpts;
      const query = metrics.reduce(
        (acc, metricName) => {
          acc[metricName] = opts;

          return acc;
        },
        {} as Record<PodMetricKey, typeof opts>,
      );

      return requestMetrics(query, {
        namespace,
        ...timeRangeOpts,
      });
    };
  },
});

export default requestPodMetricsInjectable;
