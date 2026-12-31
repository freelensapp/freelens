/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";
import { listServicesInOrder } from "./service-lookup";

import type { CoreV1Api, V1Service } from "@kubernetes/client-node";

import type { PrometheusServiceLookup } from "./service-lookup";

export interface PrometheusService extends PrometheusServiceInfo {
  kind: string;
}

/**
 * Sends an instant query to the service of a provider and gives the answer of the HTTP API of Prometheus as it came.
 */
export type QueryPrometheus = (query: string) => Promise<unknown>;

export interface PrometheusServiceInfo {
  namespace: string;
  service: string;
  port: number;
  /**
   * The path under which the service has the Prometheus API, when it is not the root.
   */
  prefix?: string;
  /**
   * Options that the provider found with the service and that are added to the options of every query sent to it,
   * such as the name of the cluster to filter on when a metrics backend holds the series of several clusters.
   */
  queryOpts?: Record<string, string>;
  /**
   * Finds the `queryOpts` with a query to the service, for a provider that cannot tell them without one. The caller
   * remembers what it finds for the service, so it does not run for every request of metrics. It rejects when it finds
   * nothing, and then the queries are sent without these options.
   */
  findQueryOpts?: (query: QueryPrometheus) => Promise<Record<string, string>>;
}

/**
 * Builds the PromQL of a query from its options.
 *
 * Returns `undefined` for a query the provider knows but has no metric for: the query is not sent, and its result
 * is empty, the same as a query whose series do not exist. A name the provider does not know throws.
 */
export type GetPrometheusQuery = (opts: Record<string, string>, queryName: string) => string | undefined;

/**
 * kube-state-metrics keeps the resource requests and limits of init containers (e.g. native sidecars with
 * restartPolicy: Always) in their own series, so a query for an init container reads those instead of
 * the kube_pod_container_resource_* series.
 */
export const podContainerResourceMetric = (opts: Record<string, string>, kind: "requests" | "limits") =>
  opts.containerType === "initContainers"
    ? `kube_pod_init_container_resource_${kind}`
    : `kube_pod_container_resource_${kind}`;

export interface PrometheusProvider {
  readonly kind: string;
  readonly name: string;
  readonly isConfigurable: boolean;
  /**
   * A fallback provider is tried by Auto Detect only after every other provider, so that it is chosen only when no
   * other provider found a service.
   */
  readonly isFallback?: boolean;

  getQuery: GetPrometheusQuery;
  getPrometheusService(lookup: PrometheusServiceLookup): Promise<PrometheusService>;
  /**
   * Finds `queryOpts` or `findQueryOpts` for the service at the address that the user set, which is used without
   * `getPrometheusService`. The namespace of the address need not be one of the namespaces to search.
   */
  describeService?(client: CoreV1Api, address: PrometheusServiceInfo): Promise<PrometheusServiceInfo>;
}

export interface CreatePrometheusProviderOpts {
  readonly kind: string;
  readonly name: string;
  readonly isConfigurable: boolean;
  readonly isFallback?: boolean;

  getQuery: GetPrometheusQuery;
  getService(lookup: PrometheusServiceLookup): Promise<PrometheusServiceInfo>;
  describeService?(client: CoreV1Api, address: PrometheusServiceInfo): Promise<PrometheusServiceInfo>;
}

export const createPrometheusProvider = ({
  getService,
  ...opts
}: CreatePrometheusProviderOpts): PrometheusProvider => ({
  ...opts,
  getPrometheusService: async (lookup) => {
    try {
      return {
        kind: opts.kind,
        ...(await getService(lookup)),
      };
    } catch (error) {
      throw new Error(`Failed to find Prometheus provider for "${opts.name}"`, { cause: error });
    }
  },
});

const getServiceInfo = ({ metadata, spec }: V1Service): PrometheusServiceInfo | undefined => {
  const port = spec?.ports?.[0]?.port;

  return metadata?.namespace && metadata.name && port
    ? { namespace: metadata.namespace, service: metadata.name, port }
    : undefined;
};

/**
 * Finds the first service that has all the labels of a selector. The selectors are tried in their order, each in every
 * namespace of the lookup before the next one.
 */
export async function findFirstNamespacedService(
  lookup: PrometheusServiceLookup,
  ...selectors: Record<string, string>[]
): Promise<PrometheusServiceInfo> {
  for (const selector of selectors) {
    for await (const service of listServicesInOrder(lookup)) {
      const labels = service.metadata?.labels;
      const info = getServiceInfo(service);

      if (info && Object.entries(selector).every(([key, value]) => labels?.[key] === value)) {
        return info;
      }
    }
  }

  throw new Error(`No service found in the namespaces ${lookup.namespaces.join(", ")}`);
}

/**
 * Finds a service by its name in one namespace, which has to be one of the namespaces of the lookup.
 */
export async function findNamespacedService(
  lookup: PrometheusServiceLookup,
  name: string,
  namespace: string,
): Promise<PrometheusServiceInfo> {
  const service = (await lookup.listServices(namespace)).find(({ metadata }) => metadata?.name === name);

  if (!service) {
    throw new Error(`No service "${name}" found in namespace="${namespace}"`);
  }

  const info = getServiceInfo(service);

  if (!info) {
    throw new Error(`Service found in namespace="${namespace}" did not have required information`);
  }

  return info;
}

export interface BytesSentArgs {
  rateAccuracy: string;
  ingress: string;
  namespace: string;
  statuses: string;
}

export function bytesSent({ rateAccuracy, ingress, namespace, statuses }: BytesSentArgs): string {
  return `sum(rate(nginx_ingress_controller_bytes_sent_sum{ingress="${ingress}",namespace="${namespace}",status=~"${statuses}"}[${rateAccuracy}])) by (ingress, namespace)`;
}

/**
 * Only include the node label selector when `opts.nodes` is present.
 * For metric references that have no other label matchers, use this version
 * which wraps the selector in `{...}` braces (no leading comma).
 *
 * @example
 *   `node_memory_...${nodeFilter(opts, "kubernetes_node")}` // → node_memory_...{kubernetes_node=~"n1|n2"}
 *   `node_memory_...${nodeFilter(opts, "kubernetes_node")}` // → node_memory_... (when opts.nodes is empty)
 */
export function nodeFilter(opts: Record<string, string>, label: string): string {
  return opts.nodes ? `{${label}=~"${opts.nodes}"}` : "";
}

/**
 * For metric references that already have other label matchers inside `{...}`,
 * use this version which adds a leading comma.
 *
 * @example
 *   `kube_node_status_capacity{resource="memory"${nodeFilterAdditive(opts, "node")}}`
 *   // → kube_node_status_capacity{resource="memory",node=~"n1|n2"}
 *   // → kube_node_status_capacity{resource="memory"} (when opts.nodes is empty)
 */
export function nodeFilterAdditive(opts: Record<string, string>, label: string): string {
  return opts.nodes ? `,${label}=~"${opts.nodes}"` : "";
}

export const prometheusProviderInjectionToken = getInjectionToken<PrometheusProvider>({
  id: "prometheus-provider",
});
