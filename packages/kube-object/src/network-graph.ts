/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { EndpointSlice } from "./specifics/endpoint-slice";
import type { Pod } from "./specifics/pod";
import type { Service } from "./specifics/service";

export type NetworkGraphNodeKind = "Service" | "EndpointSlice" | "Pod";

export type NetworkVerdictLevel = "ok" | "warning" | "error" | "unknown";

export interface NetworkVerdict {
  level: NetworkVerdictLevel;
  message: string;
}

export interface NetworkGraphNode {
  /** Stable and human-readable, e.g. `Service/default/web`. */
  id: string;
  kind: NetworkGraphNodeKind;
  namespace: string;
  name: string;
  verdict: NetworkVerdict;
  details: string[];
}

export type NetworkGraphEdgeKind = "is backed by" | "targets" | "selects";

export interface NetworkGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: NetworkGraphEdgeKind;
  /** The field this edge was derived from, so a reader can check it. */
  evidence: string;
}

export interface NetworkGraph {
  nodes: NetworkGraphNode[];
  edges: NetworkGraphEdge[];
}

export interface BuildNetworkGraphInput {
  services: Service[];
  endpointSlices: EndpointSlice[];
  pods: Pod[];
}

const kindRank: Record<NetworkGraphNodeKind, number> = {
  Service: 0,
  EndpointSlice: 1,
  Pod: 2,
};

const byKindNamespaceName = (a: NetworkGraphNode, b: NetworkGraphNode) =>
  kindRank[a.kind] - kindRank[b.kind] || a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name);

const nodeId = (kind: NetworkGraphNodeKind, namespace: string, name: string) => `${kind}/${namespace}/${name}`;

function sliceBelongsToService(slice: EndpointSlice, service: Service): boolean {
  if (slice.getNs() !== service.getNs()) {
    return false;
  }

  if (slice.metadata.labels?.["kubernetes.io/service-name"] === service.getName()) {
    return true;
  }

  return slice.getOwnerRefs().some((ref) => ref.kind === "Service" && ref.name === service.getName());
}

function podMatchesSelector(pod: Pod, selector: Partial<Record<string, string>>): boolean {
  const labels = pod.metadata.labels ?? {};

  return Object.entries(selector).every(([key, value]) => labels[key] === value);
}

function serviceVerdict(service: Service, slices: EndpointSlice[]): NetworkVerdict {
  if (service.getType() === "LoadBalancer" && service.getExternalIps().length === 0) {
    return { level: "warning", message: "Load balancer has no external address yet" };
  }

  if (service.spec?.externalName) {
    return { level: "ok", message: `External name ${service.spec.externalName}` };
  }

  if (slices.length === 0) {
    // A selectorless Service gets its endpoints from a manually managed
    // Endpoints object, which this graph does not read, so its state is
    // unknown rather than broken.
    return service.getSelector().length === 0
      ? { level: "unknown", message: "No selector and no EndpointSlices" }
      : { level: "error", message: "No EndpointSlices back this Service" };
  }

  const totals = slices.reduce(
    (acc, slice) => {
      const counts = slice.getEndpointCounts();

      acc.total += counts.total;
      acc.ready += counts.ready;
      acc.notReady += counts.notReady;

      return acc;
    },
    { total: 0, ready: 0, notReady: 0 },
  );

  if (totals.ready === 0) {
    return { level: "error", message: `0 of ${totals.total} endpoints are ready` };
  }

  if (totals.notReady > 0) {
    return { level: "warning", message: `${totals.ready} of ${totals.total} endpoints are ready` };
  }

  return { level: "ok", message: `${totals.ready} of ${totals.total} endpoints are ready` };
}

function sliceVerdict(slice: EndpointSlice): NetworkVerdict {
  const counts = slice.getEndpointCounts();

  if (counts.total === 0) {
    return { level: "error", message: "No endpoints" };
  }

  if (counts.ready === 0) {
    return { level: "error", message: `0 of ${counts.total} endpoints are ready` };
  }

  if (counts.notReady > 0 || counts.terminating > 0) {
    return { level: "warning", message: `${counts.ready} of ${counts.total} endpoints are ready` };
  }

  return { level: "ok", message: `${counts.ready} of ${counts.total} endpoints are ready` };
}

/**
 * Build the declared traffic graph Service -> EndpointSlice -> Pod from
 * objects that are already loaded. Pure and deterministically ordered, so
 * the graph view, the text summary and the JSON export render the same
 * facts in the same order.
 */
export function buildNetworkGraph({ services, endpointSlices, pods }: BuildNetworkGraphInput): NetworkGraph {
  const nodes = new Map<string, NetworkGraphNode>();
  const edges: NetworkGraphEdge[] = [];

  const addNode = (node: NetworkGraphNode) => {
    if (!nodes.has(node.id)) {
      nodes.set(node.id, node);
    }
  };

  const addPodNode = (pod: Pod) => {
    addNode({
      id: nodeId("Pod", pod.getNs() ?? "", pod.getName()),
      kind: "Pod",
      namespace: pod.getNs() ?? "",
      name: pod.getName(),
      verdict: { level: "ok", message: pod.getStatusPhase() ?? "Unknown phase" },
      details: [pod.spec?.nodeName ? `Node ${pod.spec.nodeName}` : "No node assigned"],
    });
  };

  for (const service of [...services].sort(
    (a, b) => a.getNs().localeCompare(b.getNs()) || a.getName().localeCompare(b.getName()),
  )) {
    const namespace = service.getNs();
    const id = nodeId("Service", namespace, service.getName());
    const slices = endpointSlices.filter((slice) => sliceBelongsToService(slice, service));

    addNode({
      id,
      kind: "Service",
      namespace,
      name: service.getName(),
      verdict: serviceVerdict(service, slices),
      details: [
        `Type ${service.getType()}`,
        service.getPorts().length > 0 ? `Ports ${service.getPorts().join(", ")}` : "No ports",
      ],
    });

    for (const slice of slices) {
      const sliceId = nodeId("EndpointSlice", namespace, slice.getName());

      addNode({
        id: sliceId,
        kind: "EndpointSlice",
        namespace,
        name: slice.getName(),
        verdict: sliceVerdict(slice),
        details: [
          `Address type ${slice.addressType}`,
          slice.getPortsString() ? `Ports ${slice.getPortsString()}` : "No ports",
        ],
      });

      edges.push({
        id: `${id}->${sliceId}`,
        from: id,
        to: sliceId,
        kind: "is backed by",
        evidence: "EndpointSlice service-name label or owner reference",
      });

      for (const endpoint of slice.endpoints ?? []) {
        if (endpoint.targetRef?.kind !== "Pod" || !endpoint.targetRef.name) {
          continue;
        }

        const pod = pods.find(
          (candidate) => candidate.getNs() === namespace && candidate.getName() === endpoint.targetRef?.name,
        );

        if (pod) {
          addPodNode(pod);
        } else {
          addNode({
            id: nodeId("Pod", namespace, endpoint.targetRef.name),
            kind: "Pod",
            namespace,
            name: endpoint.targetRef.name,
            verdict: { level: "unknown", message: "Pod was not loaded" },
            details: endpoint.nodeName ? [`Node ${endpoint.nodeName}`] : [],
          });
        }

        edges.push({
          id: `${sliceId}->${nodeId("Pod", namespace, endpoint.targetRef.name)}`,
          from: sliceId,
          to: nodeId("Pod", namespace, endpoint.targetRef.name),
          kind: "targets",
          evidence: `Endpoint targetRef, addresses ${endpoint.addresses.join(", ") || "none"}`,
        });
      }
    }

    const selector = service.spec?.selector;

    if (selector && Object.keys(selector).length > 0) {
      const matched = pods.filter((pod) => pod.getNs() === namespace && podMatchesSelector(pod, selector));

      for (const pod of matched) {
        addPodNode(pod);
        edges.push({
          id: `${id}->${nodeId("Pod", namespace, pod.getName())}`,
          from: id,
          to: nodeId("Pod", namespace, pod.getName()),
          kind: "selects",
          evidence: `Service selector ${service.getSelector().join(", ")}`,
        });
      }
    }
  }

  return {
    nodes: [...nodes.values()].sort(byKindNamespaceName),
    edges: edges.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

/** One plain-language line per node and per edge, in graph order. */
export function summarizeNetworkGraph(graph: NetworkGraph): string[] {
  return [
    ...graph.nodes.map((node) => `${node.id}: ${node.verdict.level} - ${node.verdict.message}`),
    ...graph.edges.map((edge) => `${edge.from} ${edge.kind} ${edge.to} (${edge.evidence})`),
  ];
}
