/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { buildNetworkGraph, summarizeNetworkGraph } from "./network-graph";
import { EndpointSlice } from "./specifics/endpoint-slice";
import { Pod } from "./specifics/pod";
import { Service } from "./specifics/service";

const metadata = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  namespace: "default",
  uid: name,
  resourceVersion: "1",
  selfLink: `/api/v1/namespaces/default/${name}`,
  ...extra,
});

const makeService = (over: Record<string, unknown> = {}) =>
  new Service({
    apiVersion: "v1",
    kind: "Service",
    metadata: metadata("web"),
    spec: {
      type: "ClusterIP",
      clusterIP: "10.0.0.10",
      sessionAffinity: "None",
      selector: { app: "web" },
      ports: [{ port: 80, targetPort: 8080, protocol: "TCP" }],
      ...over,
    },
  } as never);

const makeSlice = (name: string, endpoints: unknown[], labelName = "web") =>
  new EndpointSlice({
    apiVersion: "discovery.k8s.io/v1",
    kind: "EndpointSlice",
    metadata: metadata(name, { labels: { "kubernetes.io/service-name": labelName } }),
    addressType: "IPv4",
    ports: [{ port: 8080, protocol: "TCP" }],
    endpoints,
  } as never);

const endpoint = (podName: string, ready: boolean) => ({
  addresses: ["10.1.0.5"],
  conditions: { ready, serving: ready, terminating: false },
  nodeName: "node-1",
  targetRef: { kind: "Pod", name: podName, namespace: "default" },
});

const makePod = (name: string, labels: Record<string, string> = { app: "web" }) =>
  new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: metadata(name, { labels }),
    spec: { containers: [], nodeName: "node-1" },
    status: { phase: "Running", conditions: [] },
  } as never);

describe("buildNetworkGraph", () => {
  it("given a healthy Service, then it links Service -> EndpointSlice -> Pod with an ok verdict", () => {
    const graph = buildNetworkGraph({
      services: [makeService()],
      endpointSlices: [makeSlice("web-abc", [endpoint("web-1", true)])],
      pods: [makePod("web-1")],
    });

    expect(graph.nodes.map((node) => node.id)).toEqual([
      "Service/default/web",
      "EndpointSlice/default/web-abc",
      "Pod/default/web-1",
    ]);
    expect(graph.nodes[0]?.verdict).toEqual({ level: "ok", message: "1 of 1 endpoints are ready" });
    expect(graph.edges.map((edge) => edge.kind)).toEqual(
      expect.arrayContaining(["is backed by", "targets", "selects"]),
    );
    expect(summarizeNetworkGraph(graph)[0]).toBe("Service/default/web: ok - 1 of 1 endpoints are ready");
  });

  it("given no EndpointSlices, then a Service with a selector is an error", () => {
    const graph = buildNetworkGraph({ services: [makeService()], endpointSlices: [], pods: [] });

    expect(graph.nodes[0]?.verdict).toEqual({ level: "error", message: "No EndpointSlices back this Service" });
  });

  it("given only not-ready endpoints, then the Service is an error and ready: false stays visible", () => {
    const graph = buildNetworkGraph({
      services: [makeService()],
      endpointSlices: [makeSlice("web-abc", [endpoint("web-1", false)])],
      pods: [makePod("web-1")],
    });

    expect(graph.nodes[0]?.verdict).toEqual({ level: "error", message: "0 of 1 endpoints are ready" });
    expect(graph.nodes[1]?.verdict.level).toBe("error");
  });

  it("given some ready and some not-ready endpoints, then the Service is a warning", () => {
    const graph = buildNetworkGraph({
      services: [makeService()],
      endpointSlices: [makeSlice("web-abc", [endpoint("web-1", true), endpoint("web-2", false)])],
      pods: [makePod("web-1"), makePod("web-2")],
    });

    expect(graph.nodes[0]?.verdict).toEqual({ level: "warning", message: "1 of 2 endpoints are ready" });
  });

  it("given a LoadBalancer without an address, then the Service is a warning", () => {
    const graph = buildNetworkGraph({
      services: [makeService({ type: "LoadBalancer" })],
      endpointSlices: [makeSlice("web-abc", [endpoint("web-1", true)])],
      pods: [makePod("web-1")],
    });

    expect(graph.nodes[0]?.verdict.level).toBe("warning");
  });

  it("given a selectorless Service without slices, then the verdict is unknown, not error", () => {
    const graph = buildNetworkGraph({ services: [makeService({ selector: undefined })], endpointSlices: [], pods: [] });

    expect(graph.nodes[0]?.verdict.level).toBe("unknown");
  });

  it("given a Pod that was not loaded, then it still appears as an unknown node", () => {
    const graph = buildNetworkGraph({
      services: [makeService()],
      endpointSlices: [makeSlice("web-abc", [endpoint("web-9", true)])],
      pods: [],
    });

    const podNode = graph.nodes.find((node) => node.kind === "Pod");

    expect(podNode?.verdict).toEqual({ level: "unknown", message: "Pod was not loaded" });
  });

  it("given a Pod whose labels do not match, then there is no selects edge", () => {
    const graph = buildNetworkGraph({
      services: [makeService()],
      endpointSlices: [],
      pods: [makePod("other-1", { app: "other" })],
    });

    expect(graph.edges.some((edge) => edge.kind === "selects")).toBe(false);
    expect(graph.nodes.some((node) => node.name === "other-1")).toBe(false);
  });

  it("given the same input twice, then the output order is identical", () => {
    const input = {
      services: [makeService()],
      endpointSlices: [makeSlice("web-abc", [endpoint("web-1", true)])],
      pods: [makePod("web-1")],
    };

    expect(buildNetworkGraph(input)).toEqual(buildNetworkGraph(input));
  });
});
