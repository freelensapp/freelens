/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { CoreV1Api, V1Service } from "@kubernetes/client-node";

import type { PrometheusServiceInfo } from "./provider";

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

type Labels = Partial<Record<string, string>>;

export interface VictoriaMetricsServices {
  labelSelector: string;
  isSingleNode: (labels: Labels) => boolean;
  isVmselect: (labels: Labels) => boolean;
}

/**
 * Finds the service that answers queries, of a single-node VictoriaMetrics or else of a cluster, with one request.
 */
export const findVictoriaMetricsService = async (
  client: CoreV1Api,
  { labelSelector, isSingleNode, isVmselect }: VictoriaMetricsServices,
): Promise<PrometheusServiceInfo> => {
  const { items } = await client.listServiceForAllNamespaces({ labelSelector });

  const find = (matches: (labels: Labels) => boolean, prefix?: string) => {
    const toServiceInfo = ({ metadata, spec }: V1Service): PrometheusServiceInfo[] => {
      // The other ports, if any, take data in: Graphite, OpenTSDB, InfluxDB
      const port = spec?.ports?.find(({ name }) => name === "http") ?? spec?.ports?.[0];

      return metadata?.namespace && metadata.name && port && matches(metadata.labels ?? {})
        ? [{ namespace: metadata.namespace, service: metadata.name, port: port.port, prefix }]
        : [];
    };

    return items.flatMap(toServiceInfo)[0];
  };

  const service = find(isSingleNode) ?? find(isVmselect, vmselectPathPrefix);

  if (!service) {
    throw new Error("No VictoriaMetrics service found from any namespace");
  }

  return service;
};
