/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { object } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import requestPrometheusInjectable from "./request-prometheus.injectable";

import type { Cluster } from "../common/cluster/cluster";
import type { RequestMetricsParams } from "../common/k8s-api/endpoints/metrics.api/request-metrics.injectable";

/**
 * How long main waits for the answer of one query, through the proxy of the service and from a direct URL alike.
 *
 * Prometheus and Thanos Query cut a query at two minutes by default (`--query.timeout`), so a query still without an
 * answer after 150 s is not one that the backend would still answer: the connection stalled on its way, and nothing
 * else ends it, because the API server does not apply its request timeout to the proxy of a service. A view refreshes
 * its metrics one request at a time, so a query without a bound would hold back every later refresh. The route does
 * not run a query cut by it again: it repeats no attempt that took 10 s or more.
 */
export const metricsQueryTimeoutMs = 150_000;

export type GetMetrics = (
  cluster: Cluster,
  prometheusPath: string,
  queryParams: RequestMetricsParams & { query: string },
  signal?: AbortSignal,
  prefix?: string,
) => Promise<unknown>;

const getMetricsInjectable = getInjectable({
  id: "get-metrics",

  instantiate: (di): GetMetrics => {
    const requestPrometheus = di.inject(requestPrometheusInjectable);

    return async (cluster, prometheusPath, queryParams, signal, prefix) => {
      const params = new URLSearchParams();

      for (const [key, value] of object.entries(queryParams)) {
        params.append(key, value.toString());
      }

      return requestPrometheus(cluster, prometheusPath, {
        endpoint: "query_range",
        params,
        prefix,
        timeout: metricsQueryTimeoutMs,
        signal,
      });
    };
  },
});

export default getMetricsInjectable;
