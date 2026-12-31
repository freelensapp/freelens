/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import {
  gkeClusterNameAnnotation,
  gkePrometheusProviderKind,
  gmpFrontendAppLabels,
  gmpFrontendImage,
  gmpFrontendServiceNames,
} from "./gke-frontend";
import { createPrometheusProvider, prometheusProviderInjectionToken } from "./provider";
import { listServicesInOrder } from "./service-lookup";

import type { CoreV1Api, V1Pod, V1Service } from "@kubernetes/client-node";

import type { GetPrometheusQuery, PrometheusServiceInfo, QueryPrometheus } from "./provider";
import type { PrometheusServiceLookup } from "./service-lookup";

/**
 * The query option that carries the name of the GKE cluster, from `gkeClusterNameAnnotation` or from the metrics.
 */
export const gkeClusterNameQueryOpt = "gkeClusterName";

/**
 * The query option that carries the location of the GKE cluster, a region or a zone. The name of a cluster is unique
 * only within a project and a location. It is found in the metrics only, as the annotation has no location.
 */
export const gkeClusterLocationQueryOpt = "gkeClusterLocation";

const rateAccuracy = "5m";

/**
 * The names of the GKE labels for the labels Freelens filters on and groups by.
 */
const gkeLabelNames: Partial<Record<string, string>> = {
  namespace: "namespace_name",
  pod: "pod_name",
  container: "container_name",
  node: "node_name",
};

/**
 * The node name is a resource label of `k8s_node` only. The series of `k8s_container` and `k8s_pod` carry it as
 * system metadata, which the PromQL API exposes with the `metadata_system_` prefix.
 */
const metadataNodeNameLabel = "metadata_system_node_name";

type MonitoredResource = "k8s_container" | "k8s_pod" | "k8s_node";

const quote = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`;

const metric = (path: string) => `kubernetes_io:${path}`;

const series = (
  opts: Record<string, string>,
  path: string,
  resource: MonitoredResource,
  matchers: string[] = [],
): string => {
  const all = [`monitored_resource="${resource}"`, ...matchers];
  const clusterName = opts[gkeClusterNameQueryOpt];
  const clusterLocation = opts[gkeClusterLocationQueryOpt];

  if (clusterName) {
    all.push(`cluster_name=${quote(clusterName)}`);
  }

  if (clusterLocation) {
    all.push(`location=${quote(clusterLocation)}`);
  }

  return `${metric(path)}{${all.join(",")}}`;
};

const nodeMatchers = (opts: Record<string, string>, resource: MonitoredResource): string[] =>
  opts.nodes ? [`${resource === "k8s_node" ? "node_name" : metadataNodeNameLabel}=~"${opts.nodes}"`] : [];

const podMatchers = (opts: Record<string, string>, resource: MonitoredResource): string[] => [
  `pod_name=~"${opts.pods}"`,
  `namespace_name="${opts.namespace}"`,
  ...(resource === "k8s_container" && opts.container ? [`container_name="${opts.container}"`] : []),
];

const rate = (expr: string) => `rate(${expr}[${rateAccuracy}])`;

/**
 * Puts on each container series of `expr` the node of its pod. The series of init containers, the native sidecars
 * among them, carry no node name in their metadata, so a filter or a sum by it would leave out what they request and
 * use. The node is taken from the container of the pod that started last, so that a pod that moved to another node
 * within the window joins one node, not two, which would fail the whole query. `nodeMatcher` selects the nodes.
 *
 * `expr` is summed by pod first, so the result has one series for each pod. Under `sum by` of the node, a range query
 * of GMP fails on the series of the containers of one pod with "grouping labels must ensure unique matches", which an
 * instant query and the bare join do not.
 */
const withNodeOfPod = (opts: Record<string, string>, expr: string, nodeMatcher: string): string => {
  const uptime = series(opts, "container_uptime", "k8s_container", [nodeMatcher]);

  return `sum by (namespace_name, pod_name) (${expr}) * on (namespace_name, pod_name) group_left (${metadataNodeNameLabel}) (0 * bottomk by (namespace_name, pod_name) (1, ${uptime}) + 1)`;
};

const parseSelector = (selector: string | undefined): string[] =>
  (selector ?? "")
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);

/**
 * Sums `expr` by the labels Freelens expects, which GKE names differently: it sums by the GKE labels, renames them,
 * and sums again by the new names, so the result carries exactly the labels asked for. `names` maps a label to its
 * GKE name when the series carry it under another one than `gkeLabelNames` says.
 */
export const sumBy = (expr: string, labels: string[], names: Partial<Record<string, string>> = {}): string => {
  const sources = labels.map((label) => names[label] ?? gkeLabelNames[label] ?? label);
  const aggregated = `sum by (${sources.join(", ")}) (${expr})`;
  const renamed = labels.reduce(
    (inner, label, index) =>
      label === sources[index] ? inner : `label_replace(${inner}, "${label}", "$1", "${sources[index]}", "(.*)")`,
    aggregated,
  );

  return renamed === aggregated ? aggregated : `sum by (${labels.join(", ")}) (${renamed})`;
};

const sum = (expr: string) => `sum(${expr})`;

const nonEvictable = ['memory_type="non-evictable"'];

export const getGkeQuery: GetPrometheusQuery = (opts, queryName) => {
  switch (opts.category) {
    case "cluster": {
      const containers = (path: string, matchers: string[] = []) => {
        const containerSeries = series(opts, path, "k8s_container", matchers);

        return opts.nodes
          ? withNodeOfPod(opts, containerSeries, `${metadataNodeNameLabel}=~"${opts.nodes}"`)
          : containerSeries;
      };
      const nodes = (path: string, matchers: string[] = []) =>
        series(opts, path, "k8s_node", [...matchers, ...nodeMatchers(opts, "k8s_node")]);

      switch (queryName) {
        case "memoryUsage":
          return sum(nodes("node_memory_used_bytes", nonEvictable));
        case "workloadMemoryUsage":
          return sum(containers("container_memory_used_bytes", nonEvictable));
        case "memoryRequests":
          return sum(containers("container_memory_request_bytes"));
        case "memoryLimits":
          return sum(containers("container_memory_limit_bytes"));
        case "memoryCapacity":
          return sum(nodes("node_memory_total_bytes"));
        case "memoryAllocatableCapacity":
          return sum(nodes("node_memory_allocatable_bytes"));
        case "cpuUsage":
          return sum(rate(nodes("node_cpu_core_usage_time")));
        case "cpuRequests":
          return sum(containers("container_cpu_request_cores"));
        case "cpuLimits":
          return sum(containers("container_cpu_limit_cores"));
        case "cpuCapacity":
          return sum(nodes("node_cpu_total_cores"));
        case "cpuAllocatableCapacity":
          return sum(nodes("node_cpu_allocatable_cores"));
        case "podUsage":
          // Every pod has a container that carries the node, so the pods are counted without the join.
          return `count(count by (namespace_name, pod_name) (${series(opts, "container_uptime", "k8s_container", nodeMatchers(opts, "k8s_container"))}))`;
        case "podCapacity":
        case "podAllocatableCapacity":
          return undefined;
        case "fsSize":
          return sum(nodes("node_ephemeral_storage_total_bytes"));
        case "fsUsage":
          return sum(nodes("node_ephemeral_storage_used_bytes"));
      }
      break;
    }
    case "nodes": {
      const nodes = (path: string, matchers: string[] = []) => series(opts, path, "k8s_node", matchers);
      const byNode = (expr: string) => sumBy(expr, ["node"]);
      const containers = (path: string, matchers: string[] = []) => series(opts, path, "k8s_container", matchers);
      const byNodeOfContainer = (expr: string) => sumBy(expr, ["node"], { node: metadataNodeNameLabel });

      switch (queryName) {
        case "memoryUsage":
          return byNode(nodes("node_memory_used_bytes", nonEvictable));
        case "workloadMemoryUsage":
          return byNodeOfContainer(
            withNodeOfPod(
              opts,
              containers("container_memory_used_bytes", nonEvictable),
              `${metadataNodeNameLabel}!=""`,
            ),
          );
        case "memoryCapacity":
          return byNode(nodes("node_memory_total_bytes"));
        case "memoryAllocatableCapacity":
          return byNode(nodes("node_memory_allocatable_bytes"));
        case "cpuUsage":
          return byNode(rate(nodes("node_cpu_core_usage_time")));
        case "cpuCapacity":
          return byNode(nodes("node_cpu_total_cores"));
        case "cpuAllocatableCapacity":
          return byNode(nodes("node_cpu_allocatable_cores"));
        case "fsSize":
          return byNode(nodes("node_ephemeral_storage_total_bytes"));
        case "fsUsage":
          return byNode(nodes("node_ephemeral_storage_used_bytes"));
      }
      break;
    }
    case "pods": {
      const containers = (path: string, matchers: string[] = []) =>
        series(opts, path, "k8s_container", [...matchers, ...podMatchers(opts, "k8s_container")]);
      const pods = (path: string) => series(opts, path, "k8s_pod", podMatchers(opts, "k8s_pod"));
      const bySelector = (expr: string) => sumBy(expr, parseSelector(opts.selector));

      switch (queryName) {
        case "cpuUsage":
          return bySelector(rate(containers("container_cpu_core_usage_time")));
        case "cpuRequests":
          return bySelector(containers("container_cpu_request_cores"));
        case "cpuLimits":
          return bySelector(containers("container_cpu_limit_cores"));
        case "memoryUsage":
          return bySelector(containers("container_memory_used_bytes", nonEvictable));
        case "memoryRequests":
          return bySelector(containers("container_memory_request_bytes"));
        case "memoryLimits":
          return bySelector(containers("container_memory_limit_bytes"));
        case "fsUsage":
          return bySelector(containers("container_ephemeral_storage_used_bytes"));
        case "fsWrites":
        case "fsReads":
          return undefined;
        case "networkReceive":
          return bySelector(rate(pods("pod_network_received_bytes_count")));
        case "networkTransmit":
          return bySelector(rate(pods("pod_network_sent_bytes_count")));
      }
      break;
    }
    case "pvc": {
      // The series of a volume that a claim backs carry the claim in labels of their own. A claim mounted by several
      // pods has a series for each of them, all for the same disk, so the query takes their maximum, not the sum.
      const claim = (path: string) =>
        `max(${series(opts, path, "k8s_pod", [
          `persistentvolumeclaim_name=${quote(opts.pvc ?? "")}`,
          `persistentvolumeclaim_namespace=${quote(opts.namespace ?? "")}`,
        ])})`;

      switch (queryName) {
        case "diskUsage":
          return claim("pod_volume_used_bytes");
        case "diskCapacity":
          return claim("pod_volume_total_bytes");
      }
      break;
    }
    case "ingress":
      switch (queryName) {
        case "bytesSentSuccess":
        case "bytesSentFailure":
        case "requestDurationSeconds":
        case "responseDurationSeconds":
          return undefined;
      }
      break;
  }

  throw new Error(`Unknown queryName="${queryName}" for category="${opts.category}"`);
};

/**
 * The image from any registry, with a tag or a digest, or without either. A name that only starts or ends the same is
 * another image.
 */
const isGmpFrontendImage = (image = "") => {
  const repository = image.replace(/@.*$/, "").replace(/:[^/:]*$/, "");

  return repository === gmpFrontendImage || repository.endsWith(`/${gmpFrontendImage}`);
};

/**
 * The pods that the Service selects.
 */
async function listPodsOfService(client: CoreV1Api, service: V1Service): Promise<V1Pod[]> {
  const namespace = service.metadata?.namespace;
  const selector = Object.entries(service.spec?.selector ?? {});

  if (!namespace || selector.length === 0) {
    return [];
  }

  const labelSelector = selector.map(([key, value]) => `${key}=${value}`).join(",");
  const { items } = await client.listNamespacedPod({ namespace, labelSelector });

  return items;
}

const runsGmpFrontend = (pod: V1Pod) => pod.spec?.containers.some(({ image }) => isGmpFrontendImage(image)) ?? false;

/**
 * The node of one of the pods. A pod that ended, such as an evicted one, may name a node that is long gone.
 */
const getNodeOfPods = (pods: V1Pod[]): string | undefined =>
  pods.find(({ spec, status }) => spec?.nodeName && status?.phase !== "Failed" && status?.phase !== "Succeeded")?.spec
    ?.nodeName;

interface InstantVector {
  status?: unknown;
  data?: { resultType?: unknown; result?: { metric?: Partial<Record<string, unknown>> }[] };
}

/**
 * Finds the name and the location of the GKE cluster that a node belongs to, in the labels of the metrics of the node.
 * Anything but one series that carries both rejects, as a guess would show the metrics of another cluster.
 */
async function findGkeClusterOfNode(query: QueryPrometheus, nodeName: string): Promise<Record<string, string>> {
  const answer = (await query(
    `count by (cluster_name, location) (${metric("node_cpu_total_cores")}{node_name=${quote(nodeName)}})`,
  )) as InstantVector | undefined;
  const result = answer?.data?.result;

  if (answer?.status !== "success" || answer.data?.resultType !== "vector" || !Array.isArray(result)) {
    throw new Error(`The query for the GKE cluster of the node "${nodeName}" did not return a vector`);
  }

  if (result.length !== 1) {
    throw new Error(`Found ${result.length} GKE clusters for the node "${nodeName}" in the metrics, not one`);
  }

  const { cluster_name: name, location } = result[0]?.metric ?? {};

  if (typeof name !== "string" || !name || typeof location !== "string" || !location) {
    throw new Error(`The metrics of the node "${nodeName}" do not name both the GKE cluster and its location`);
  }

  return { [gkeClusterNameQueryOpt]: name, [gkeClusterLocationQueryOpt]: location };
}

const getClusterNameFromAnnotation = (service: V1Service | undefined): string | undefined =>
  service?.metadata?.annotations?.[gkeClusterNameAnnotation]?.trim() || undefined;

/**
 * How the queries sent to the frontend are filtered on the GKE cluster: by the annotation of the Service, or else by
 * what the metrics of the node of its pods say.
 */
const getClusterFilter = (
  clusterName: string | undefined,
  pods: V1Pod[],
): Pick<PrometheusServiceInfo, "queryOpts" | "findQueryOpts"> => {
  if (clusterName) {
    return { queryOpts: { [gkeClusterNameQueryOpt]: clusterName } };
  }

  const nodeName = getNodeOfPods(pods);

  return nodeName ? { findQueryOpts: (query) => findGkeClusterOfNode(query, nodeName) } : {};
};

/**
 * The candidates for the GMP frontend, in the order they are tried: by name, then by the label `app`.
 */
async function* listCandidates(lookup: PrometheusServiceLookup): AsyncGenerator<V1Service> {
  const criteria = [
    ...gmpFrontendServiceNames.map(
      (name) =>
        ({ metadata }: V1Service) =>
          metadata?.name === name,
    ),
    ...gmpFrontendAppLabels.map(
      (app) =>
        ({ metadata }: V1Service) =>
          metadata?.labels?.app === app,
    ),
  ];

  for (const matches of criteria) {
    for await (const service of listServicesInOrder(lookup)) {
      if (matches(service)) {
        yield service;
      }
    }
  }
}

export async function findGmpFrontendService(lookup: PrometheusServiceLookup): Promise<PrometheusServiceInfo> {
  const checked = new Set<string>();

  for await (const service of listCandidates(lookup)) {
    const namespace = service.metadata?.namespace;
    const name = service.metadata?.name;
    const ports = service.spec?.ports ?? [];
    const port = ports.find((port) => port.name === "web") ?? ports[0];

    if (!namespace || !name || !port) {
      continue;
    }

    const key = `${namespace}/${name}`;

    if (checked.has(key)) {
      continue;
    }

    checked.add(key);

    let frontendPods: V1Pod[];

    try {
      frontendPods = (await listPodsOfService(lookup.client, service)).filter(runsGmpFrontend);
    } catch {
      continue;
    }

    if (frontendPods.length === 0) {
      continue;
    }

    return {
      namespace,
      service: name,
      port: port.port,
      ...getClusterFilter(getClusterNameFromAnnotation(service), frontendPods),
    };
  }

  throw new Error(`No service found whose pods run the image ${gmpFrontendImage}`);
}

/**
 * The Service at an address, or `undefined` when the user may not read it.
 */
async function readServiceIfAllowed(client: CoreV1Api, name: string, namespace: string) {
  try {
    return await client.readNamespacedService({ name, namespace });
  } catch (error) {
    if ((error as { code?: unknown } | undefined)?.code === 403) {
      return undefined;
    }

    throw error;
  }
}

/**
 * Finds how to filter on the GKE cluster for a frontend whose address the user set. The image of its pods is not
 * checked, as the user chose the service.
 */
export async function describeGmpFrontendService(
  client: CoreV1Api,
  address: PrometheusServiceInfo,
): Promise<PrometheusServiceInfo> {
  const { namespace } = address;
  const service = await readServiceIfAllowed(client, address.service, namespace);
  const clusterName = getClusterNameFromAnnotation(service);

  if (clusterName) {
    return { ...address, ...getClusterFilter(clusterName, []) };
  }

  // Without the Service its pods are not known, but every node of the cluster tells the same name, so any pod will do.
  const pods = service
    ? await listPodsOfService(client, service)
    : (await client.listNamespacedPod({ namespace, limit: 100 })).items;

  return { ...address, ...getClusterFilter(undefined, pods) };
}

const gkePrometheusProviderInjectable = getInjectable({
  id: "gke-prometheus-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: gkePrometheusProviderKind,
      name: "Google Managed Prometheus",
      isConfigurable: true,
      // A Prometheus run in the cluster has the full metric set; the GKE system metrics are what is left without one.
      isFallback: true,
      getQuery: getGkeQuery,
      getService: findGmpFrontendService,
      describeService: describeGmpFrontendService,
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default gkePrometheusProviderInjectable;
