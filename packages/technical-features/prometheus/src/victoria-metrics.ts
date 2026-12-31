/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { listServicesInOrder } from "./service-lookup";

import type { PrometheusServiceInfo } from "./provider";
import type { PrometheusServiceLookup } from "./service-lookup";

/*
 * What the two VictoriaMetrics providers share. They differ in what scrapes the cluster, which decides the labels of the
 * series: the VictoriaMetrics Operator, or the scrape configuration of a chart that does without it.
 */

export const victoriaMetricsOperatorProviderKind = "victoria-metrics-operator";
export const victoriaMetricsHelmProviderKind = "victoria-metrics-helm";

/**
 * Where vmselect, the component of a VictoriaMetrics cluster that answers queries, serves the Prometheus API of the
 * default tenant. The single-node version has no tenants, and serves it at the root.
 */
export const vmselectPathPrefix = "/select/0/prometheus";

export type Labels = Partial<Record<string, string>>;

export interface VictoriaMetricsServices {
  isSingleNode: (labels: Labels) => boolean;
  isVmselect: (labels: Labels) => boolean;
}

/**
 * Finds the service that answers queries: the one of a single-node VictoriaMetrics in any namespace of the lookup, or
 * else the one of a cluster.
 */
export const findVictoriaMetricsService = async (
  lookup: PrometheusServiceLookup,
  { isSingleNode, isVmselect }: VictoriaMetricsServices,
): Promise<PrometheusServiceInfo> => {
  const find = async (
    matches: (labels: Labels) => boolean,
    prefix?: string,
  ): Promise<PrometheusServiceInfo | undefined> => {
    for await (const { metadata, spec } of listServicesInOrder(lookup)) {
      // The other ports, if any, take data in: Graphite, OpenTSDB, InfluxDB
      const port = spec?.ports?.find(({ name }) => name === "http") ?? spec?.ports?.[0];

      if (metadata?.namespace && metadata.name && port && matches(metadata.labels ?? {})) {
        return { namespace: metadata.namespace, service: metadata.name, port: port.port, prefix };
      }
    }

    return undefined;
  };

  const service = (await find(isSingleNode)) ?? (await find(isVmselect, vmselectPathPrefix));

  if (!service) {
    throw new Error(`No VictoriaMetrics service found in the namespaces ${lookup.namespaces.join(", ")}`);
  }

  return service;
};
