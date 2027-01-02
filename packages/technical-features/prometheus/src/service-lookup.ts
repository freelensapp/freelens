/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { CoreV1Api, V1Service } from "@kubernetes/client-node";

/**
 * The namespaces where Prometheus is usually installed, in the order they are searched. These are exact names.
 * `default` is left out on purpose: it exists in every cluster, and many users may create services there.
 */
export const defaultPrometheusNamespaces: readonly string[] = [
  "openshift-monitoring", // OpenShift, OKD
  "cattle-monitoring-system", // Rancher
  "kubesphere-monitoring-system", // KubeSphere
  "lens-metrics", // the metrics stack of Lens
  "stacklight", // Mirantis StackLight
  "gmp-frontend", // the frontend of Google Managed Prometheus
  "gmp-public", // Google Managed Prometheus
  "gmp-system", // Google Managed Prometheus
  "monitoring", // kube-prometheus and most guides and charts
  "prometheus", // the guide of Amazon EKS
  "observability", // the observability addon of MicroK8s
  "kube-prometheus-stack", // the 1-Click App of DigitalOcean
  "prometheus-stack", // a common name in public manifests
  "kube-prometheus", // a common name in public manifests
  "monitoring-system", // a common name in public manifests
  "vm", // the documentation and the manifests of the VictoriaMetrics Operator
  "victoria-metrics", // the 1-Click App of DigitalOcean for VictoriaMetrics
  "mimir", // a common name for Grafana Mimir
  "mimir-test", // the guide of Grafana Mimir for its chart
];

/**
 * The namespaces to search for a cluster: the list the user changed, or the default one.
 */
export const getPrometheusNamespaces = (changed: readonly string[] | undefined): readonly string[] =>
  changed?.length ? changed : defaultPrometheusNamespaces;

/**
 * What the providers find their service with. One is made for each detection and shared by all its providers.
 */
export interface PrometheusServiceLookup {
  readonly client: CoreV1Api;

  /**
   * The only namespaces a provider may look in, in the order they are searched.
   */
  readonly namespaces: readonly string[];

  /**
   * The services of a namespace, listed at most once. There are none in a namespace that is not in `namespaces`, that
   * does not exist, or that the user may not read. Another failure rejects.
   */
  listServices(namespace: string): Promise<V1Service[]>;

  /**
   * The namespaces among the ones listed so far whose services the user may not list.
   */
  readonly forbiddenNamespaces: ReadonlySet<string>;

  /**
   * The first listing that failed for another reason than a namespace that is missing or forbidden.
   */
  readonly listingFailure: Error | undefined;
}

const forbidden = 403;
const notFound = 404;

export const createPrometheusServiceLookup = (
  client: CoreV1Api,
  namespaces: readonly string[],
): PrometheusServiceLookup => {
  const listings = new Map<string, Promise<V1Service[]>>();
  const forbiddenNamespaces = new Set<string>();
  let listingFailure: Error | undefined;

  const requestServices = async (namespace: string): Promise<V1Service[]> => {
    try {
      const { items } = await client.listNamespacedService({ namespace });

      return items;
    } catch (error) {
      const code = (error as { code?: unknown } | undefined)?.code;

      if (code === forbidden) {
        forbiddenNamespaces.add(namespace);
      }

      if (code === forbidden || code === notFound) {
        return [];
      }

      const failure = new Error(`Failed to list services in namespace="${namespace}": ${error}`, { cause: error });

      listingFailure ??= failure;

      throw failure;
    }
  };

  return {
    client,
    namespaces,
    forbiddenNamespaces,
    get listingFailure() {
      return listingFailure;
    },
    listServices: (namespace) => {
      if (!namespaces.includes(namespace)) {
        return Promise.resolve([]);
      }

      const listing = listings.get(namespace) ?? requestServices(namespace);

      listings.set(namespace, listing);

      return listing;
    },
  };
};

/**
 * The services of all the namespaces of the lookup, in their order. The namespaces are listed at the same time, as a
 * detection runs for every request of metrics, and one after another they would add up.
 */
export async function* listServicesInOrder(lookup: PrometheusServiceLookup): AsyncGenerator<V1Service> {
  const listings = lookup.namespaces.map((namespace) => lookup.listServices(namespace));

  // A match in an earlier namespace ends the search, and then nothing waits for the listings after it.
  for (const listing of listings) {
    listing.catch(() => {});
  }

  for (const listing of listings) {
    yield* await listing;
  }
}
