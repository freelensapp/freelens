/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { addToLanes, defaultLanes, placeLanes, type ResourceMapLane, type ResourceMapLanePlace } from "./lanes";
import { layoutView } from "./layout";
import { withRegisteredKinds } from "./registration";

import type { GraphView, ViewNode } from "./select-view";
import type { ResourceMapKind } from "./source";

const ref = (kind: string) => ({ kind, apiVersion: "example.com/v1" });
const ingress = { kind: "Ingress", apiVersion: "networking.k8s.io/v1" };
const service = { kind: "Service", apiVersion: "v1" };

describe("the lanes of the kinds that say where they belong", () => {
  const lanes: ResourceMapLane[] = [{ title: "In", kinds: [ingress] }, { kinds: [service] }];
  const add = (...places: [string, ResourceMapLanePlace?][]) =>
    addToLanes(
      lanes,
      places.map(([kind, lane]) => ({ ...ref(kind), lane })),
    ).map(({ kinds }) => kinds.map(({ kind }) => kind).join(" "));

  it("are those of another kind, or their own before or after it", () => {
    expect(
      add(["Gateway", { with: ingress }], ["Route", { before: service }], ["Function", { after: service }]),
    ).toEqual(["Ingress Gateway", "Route", "Service", "Function"]);
    expect(addToLanes(lanes, [{ ...ref("Gateway"), lane: { with: ingress } }])[0].title).toBe("In");
  });

  it("are shared by the kinds with the same place", () => {
    expect(add(["HTTPRoute", { before: service }], ["TCPRoute", { before: service }])).toEqual([
      "Ingress",
      "HTTPRoute TCPRoute",
      "Service",
    ]);
  });

  it("can be next to a kind that comes later in the list", () => {
    expect(add(["ListenerSet", { before: ref("HTTPRoute") }], ["HTTPRoute", { before: service }])).toEqual([
      "Ingress",
      "ListenerSet",
      "HTTPRoute",
      "Service",
    ]);
  });

  it("are left to the relations without a place, or next to a kind that is in no lane", () => {
    expect(
      add(
        ["Alone"],
        ["Lost", { with: ref("Nowhere") }],
        ["One", { after: ref("Two") }],
        ["Two", { after: ref("One") }],
      ),
    ).toEqual(["Ingress", "Service"]);
  });

  it("are added to those of a kind that is in one already, once for each place", () => {
    const before = { lane: { before: ingress } };

    expect(
      addToLanes(lanes, [
        { ...service, ...before },
        { ...service, ...before },
        { ...ref("Gateway"), ...before },
        { ...service, lane: { with: ingress } },
        { ...service, lane: { with: service } },
        { ...service, lane: { after: ref("Nowhere") } },
      ]),
    ).toEqual([
      { kinds: [ref("Gateway")], extraKinds: [service] },
      { title: "In", kinds: [ingress], extraKinds: [service] },
      { kinds: [service] },
    ]);
  });

  it("are next to the first one of a kind that has several, whatever else is added", () => {
    expect(
      addToLanes(lanes, [
        { ...service, lane: { before: ingress } },
        { ...ref("Route"), lane: { before: service } },
      ]),
    ).toEqual([{ kinds: [], extraKinds: [service] }, lanes[0], { kinds: [ref("Route")] }, lanes[1]]);
  });

  it("leave the given ones as they are", () => {
    const before = JSON.stringify(defaultLanes);

    addToLanes(defaultLanes, [
      { ...ref("Gateway"), lane: { with: ingress } },
      { ...service, lane: { before: ingress } },
      { ...service, lane: { with: ingress } },
    ]);
    expect(JSON.stringify(defaultLanes)).toBe(before);
  });
});

describe("the lanes of the objects of a kind that has several", () => {
  const [release, deployment, pod, configMap, secret, account] = [
    ref("Release"),
    { kind: "Deployment", apiVersion: "apps/v1" },
    { kind: "Pod", apiVersion: "v1" },
    { kind: "ConfigMap", apiVersion: "v1" },
    { kind: "Secret", apiVersion: "v1" },
    { kind: "ServiceAccount", apiVersion: "v1" },
  ];
  const node = (kindRef: ResourceMapKind, name: string): ViewNode => ({
    id: name,
    type: "object",
    kind: kindRef.kind,
    apiVersion: kindRef.apiVersion,
    label: name,
    health: "ok",
  });
  const viewOf = (nodes: ViewNode[], ...links: string[]): GraphView => ({
    nodes,
    edges: links.map((id) => {
      const [source, target] = id.split(" ");

      return { id, source, target, label: "is connected with" };
    }),
    total: nodes.length,
    omitted: 0,
    omittedProblems: [],
    collapsed: false,
    opened: new Set(),
  });
  const own: ResourceMapKind[] = [
    deployment,
    pod,
    { ...service, onlyConnected: true },
    { ...configMap, onlyConnected: true },
    { ...secret, onlyConnected: true },
  ];
  const releases: ResourceMapKind = { ...release, lane: { before: deployment } };
  const values: ResourceMapKind[] = [
    { ...configMap, lane: { before: release } },
    { ...secret, lane: { before: release } },
  ];
  /** The objects in the columns of a map of the application with the kinds of extensions. */
  const columnsOf = (view: GraphView, ...registered: ResourceMapKind[]) => {
    const { titles, laneOf } = placeLanes(view, addToLanes(defaultLanes, withRegisteredKinds(own, registered)));

    return titles.map(
      (title, lane) =>
        `${title}: ${view.nodes
          .filter((other) => laneOf(other) === lane)
          .map(({ id }) => id)
          .join(" ")}`,
    );
  };
  const web = [node(deployment, "web"), node(pod, "web-1")];

  it("are before what they configure, after what uses them, and before when they do both", () => {
    const nodes = [
      node(configMap, "values"),
      node(configMap, "both"),
      node(configMap, "env"),
      node(secret, "password"),
    ];
    const view = viewOf(
      [...nodes, node(release, "shop"), ...web],
      "values shop",
      "both shop",
      "password shop",
      "shop web",
      "web web-1",
      "web both",
      "web env",
    );

    expect(columnsOf(view, releases, ...values)).toEqual([
      "ConfigMap, Secret: values both password",
      "Release: shop",
      "Deployment: web",
      "Pod: web-1",
      "ConfigMap: env",
    ]);
    // The order of the kinds, as that of the extensions, does not matter.
    expect(columnsOf(view, ...values, releases)).toEqual(columnsOf(view, releases, ...values));
    // Two extensions can ask for the same.
    expect(columnsOf(view, releases, ...values, releases, ...values)).toEqual(columnsOf(view, releases, ...values));
  });

  it("are the ones of the application without a connection, or when no other one is on the right side", () => {
    const view = viewOf(
      [node(configMap, "alone"), node(secret, "token"), node(account, "robot"), node(release, "shop"), ...web],
      "robot token",
      "shop web",
      "web web-1",
    );

    expect(columnsOf(view, releases, ...values)).toEqual([
      "Release: shop",
      "Deployment: web",
      "Pod: web-1",
      "ConfigMap, Secret: alone token",
      "ServiceAccount: robot",
    ]);
  });

  it("change nothing when the kind that the place names is not on the map, or has no object", () => {
    const view = viewOf(
      [node(configMap, "env"), node(secret, "password"), ...web],
      "web web-1",
      "web env",
      "web password",
    );
    const without = ["Deployment: web", "Pod: web-1", "ConfigMap, Secret: env password"];

    expect(columnsOf(view)).toEqual(without);
    expect(columnsOf(view, ...values)).toEqual(without);
    expect(columnsOf(view, releases, ...values)).toEqual(without);
  });

  it("move an object of any kind only when an arrow would point back", () => {
    const view = viewOf(
      [node(service, "installed"), node(service, "by-hand"), node(release, "shop"), ...web],
      "shop installed",
      "shop web",
      "installed web",
      "by-hand web",
      "web web-1",
    );

    expect(columnsOf(view, releases, { ...service, lane: { after: release } })).toEqual([
      "Service: by-hand",
      "Release: shop",
      "Service: installed",
      "Deployment: web",
      "Pod: web-1",
    ]);
  });

  it("add up for a kind that only extensions add, and what is next to it follows", () => {
    const view = viewOf(
      [node(configMap, "values"), node(release, "shop"), node(release, "canary"), ...web],
      "values shop",
      "shop web",
      "web web-1",
      "web-1 canary",
    );

    expect(columnsOf(view, releases, { ...release, lane: { after: pod } }, ...values)).toEqual([
      "ConfigMap: values",
      "Release: shop",
      "Deployment: web",
      "Pod: web-1",
      "Release: canary",
    ]);
  });

  it("are one for the frame of the kind among the beads: that of the application when an object is in it", () => {
    const lanes = addToLanes(defaultLanes, [releases, ...values]);
    const framesOf = (view: GraphView) =>
      layoutView(view, { style: "beads", groupBy: "kind", lanes })
        .groups.toSorted((a, b) => a.x - b.x)
        .map(({ title }) => title);
    const nodes = [node(configMap, "env"), node(configMap, "values"), node(release, "shop"), ...web];
    const links = ["values shop", "shop web", "web web-1", "web env"];

    expect(framesOf(viewOf(nodes, ...links))).toEqual(["Release", "Deployment", "Pod", "ConfigMap"]);
    expect(framesOf(viewOf(nodes.toReversed(), ...links))).toEqual(["Release", "Deployment", "Pod", "ConfigMap"]);
    expect(framesOf(viewOf(nodes.slice(1), ...links.slice(0, 3)))).toEqual([
      "ConfigMap",
      "Release",
      "Deployment",
      "Pod",
    ]);
  });
});
