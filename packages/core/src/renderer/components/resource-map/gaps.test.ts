/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { buildGraph } from "./build-graph";
import { contentOf } from "./kinds";
import { expectsOfIngress, expectsOfService } from "./network/network-expectations";
import { reachFrom } from "./reach";
import { selectView } from "./select-view";

import type { ResourceMapKind } from "./kinds";
import type { GraphInput } from "./types";

const object = (kind: string, apiVersion: string, name: string, { namespace = "shop", labels, ...rest }: any = {}) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: { name, namespace, labels, uid: `${kind}-${namespace}-${name}`, resourceVersion: "1", selfLink: "/" },
    ...rest,
  } as any);

const ingress = (name: string, ...services: string[]) =>
  object("Ingress", "networking.k8s.io/v1", name, {
    spec: { rules: [{ http: { paths: services.map((service) => ({ backend: { service: { name: service } } })) } }] },
  });
const service = (name: string, spec: object = { selector: { app: name } }) => object("Service", "v1", name, { spec });
const pod = (name: string) => object("Pod", "v1", `${name}-1`, { labels: { app: name } });
const deployment = (name: string) =>
  object("Deployment", "apps/v1", name, {
    spec: { replicas: 0, template: { metadata: { labels: { app: name, version: "2" } } } },
  });
const route = (name: string, { gateway, namespace }: { gateway?: string; namespace?: string } = {}) =>
  object("Route", "example.com/v1", name, { spec: { gateway, namespace } });

const service1 = { kind: "Service", apiVersion: "v1" };
const gatewayKind = { kind: "Gateway", apiVersion: "example.com/v1" };
const routeKind = { kind: "Route", apiVersion: "example.com/v1" };
const kinds: ResourceMapKind[] = [
  { kind: "Ingress", apiVersion: "networking.k8s.io/v1", expects: expectsOfIngress },
  { ...service1, expects: expectsOfService },
  { ...gatewayKind, expects: () => ({ after: { what: "route", kinds: [routeKind], isInAnyNamespace: true } }) },
  {
    ...routeKind,
    relate: ({ spec, metadata }) =>
      spec.gateway
        ? [
            {
              ref: { ...gatewayKind, name: spec.gateway, namespace: spec.namespace ?? metadata.namespace },
              direction: "from",
            },
          ]
        : [],
    expects: ({ spec }) => (spec.gateway ? {} : { before: { what: "Gateway", kinds: [gatewayKind] } }),
  },
];

const build = (objects: KubeObject[], input: Partial<GraphInput> = {}) => {
  const { relations, expectations } = contentOf(kinds, {
    onError: (reader, error) => {
      throw error;
    },
  });

  return buildGraph({ objects, relations, expectations, referenceKinds: new Set(), isListed: () => true, ...input });
};
const gapsOf = (...params: Parameters<typeof build>) =>
  Object.fromEntries(
    [...build(...params).nodes.values()]
      .filter(({ gaps }) => gaps)
      .map(({ name, gaps }) => [
        name,
        [gaps?.before, gaps?.after].flatMap((gap) => (gap ? [`${gap.text}${gap.isSuspicious ? "!" : ""}`] : [])).join(),
      ]),
  );

describe("the gaps of a resource map", () => {
  it("draws the Service that an Ingress names and that does not exist", () => {
    const graph = build([ingress("web", "gone")]);

    expect(graph.nodes.get("/Service/shop/gone")).toMatchObject({ placeholder: "missing", health: "error" });
    expect(graph.edges).toEqual([
      { source: "networking.k8s.io/Ingress/shop/web", target: "/Service/shop/gone", label: "routes to" },
    ]);
    expect(reachFrom(graph, [service1]).nodes.size).toBe(2);
    expect(gapsOf([ingress("web", "gone")])).toEqual({});
  });

  it("does not take a Service for missing when the Services could not be listed", () => {
    const input = { isListed: (kind: string) => kind !== "/Service" };

    expect(build([ingress("web", "denied")], input).nodes.size).toBe(1);
    expect(gapsOf([ingress("web", "denied"), ingress("empty")], input)).toEqual({});
  });

  it("marks an Ingress without a Service and a Service without pods", () => {
    expect(gapsOf([ingress("empty"), service("lonely"), service("fine"), pod("fine")])).toEqual({
      empty: "no Service!",
      lonely: "no pods!",
    });
  });

  it("expects no pods of a Service that names none, and no Service of an Ingress to a resource", () => {
    const bucket = object("Ingress", "networking.k8s.io/v1", "bucket", {
      spec: { defaultBackend: { resource: { kind: "Bucket", name: "files" } } },
    });

    expect(
      gapsOf([bucket, service("manual", {}), service("dns", { type: "ExternalName", selector: { app: "none" } })]),
    ).toEqual({});
  });

  it("connects a Service with a workload that is scaled to zero", () => {
    const objects = [service("asleep"), deployment("asleep")];

    expect(gapsOf(objects)).toEqual({});
    expect(
      selectView(build(objects), { hiddenKinds: new Set(), collapsePods: true, expanded: new Set(), maxNodes: 300 })
        .edges,
    ).toMatchObject([{ source: "/Service/shop/asleep", target: "apps/Deployment/shop/asleep" }]);
  });

  it("says nothing about a side whose kinds it does not know", () => {
    expect(gapsOf([service("lonely")], { isComplete: (kind) => kind !== "apps/DaemonSet" })).toEqual({});
  });

  it("does not suspect what can be in a namespace that is not selected", () => {
    const gateway = object("Gateway", "example.com/v1", "edge");
    const objects = [gateway, route("far", { gateway: "main", namespace: "infra" }), route("lost")];

    expect(gapsOf(objects, { namespaces: new Set(["shop"]) })).toEqual({
      edge: "no route here",
      far: "Gateway in infra",
      lost: "no Gateway!",
    });
    expect(gapsOf(objects)).toEqual({ edge: "no route!", lost: "no Gateway!" });
    expect(build(objects).nodes.get("example.com/Gateway/infra/main")).toMatchObject({ placeholder: "missing" });
  });
});
