/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../../common/cluster-types";

/**
 * The groups of metrics that a Prometheus can have or miss on its own, as each comes from another exporter.
 */
export type MetricsGroup = "nodes" | "containers" | "requests";

export interface MetricsFailure {
  /**
   * The status of the HTTP answer, when there was one.
   */
  httpStatus?: number;
  message: string;
}

export interface PrometheusSource {
  /**
   * The name of the provider, as the settings show it.
   */
  provider: string;
  /**
   * The URL, or the service as the settings write it: `<namespace>/<service>:<port>`.
   */
  address: string;
  isAutoDetected: boolean;
}

export type PrometheusStatus =
  | {
      state: "answered";
      source: PrometheusSource;
      withData: MetricsGroup[];
      withoutData: MetricsGroup[];
      /**
       * The first failure, when the queries of some groups failed. Those groups are in neither list.
       */
      failure?: MetricsFailure;
    }
  | { state: "failed"; source?: PrometheusSource; failure: MetricsFailure }
  | {
      state: "not-found";
      /**
       * The name of the chosen provider, and none with auto-detection.
       */
      provider?: string;
      namespaces: string[];
      /**
       * The namespaces whose services the user may not list. Some may not exist: the API server does not tell.
       */
      forbiddenNamespaces: string[];
    }
  | { state: "auto-detection-off" };

export type MetricsServerStatus =
  { state: "answered" } | { state: "not-installed" } | { state: "failed"; failure: MetricsFailure };

export type MetricsStatus =
  | { state: "fetching-disabled" }
  | { state: "disconnected" }
  | { state: "checked"; prometheus: PrometheusStatus; metricsServer: MetricsServerStatus };

/**
 * Asks main to try whether the cluster has metrics with its settings of now.
 */
export const metricsStatusChannel = getRequestChannel<ClusterId, MetricsStatus>("cluster-metrics-status");
