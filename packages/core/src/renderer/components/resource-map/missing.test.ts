/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { keyOfNameList, type NameList } from "../../../features/object-names/common/object-names";
import { buildGraph } from "./build-graph";
import { readersOf } from "./kind-readers";
import { markMissing, neededIdsOf, neededNameListsOf } from "./missing";
import { nodeId } from "./object-ref";
import { reachAround } from "./reach";

import type { ResourceMapObjectRef, ResourceMapRelated } from "./types";

const object = (kind: string, apiVersion: string, name: string, { namespace = "shop", ...fields }: any = {}) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: { name, namespace, uid: `${kind}-${namespace}-${name}`, resourceVersion: "1", selfLink: "/" },
    ...fields,
  } as any);
const workload = (name: string, podSpec: object, namespace?: string) =>
  object("Deployment", "apps/v1", name, { namespace, spec: { template: { spec: podSpec } } });
const container = (fields: object) => ({ containers: [fields] });
const envFrom = (configMap: string, optional?: boolean) =>
  container({ envFrom: [{ configMapRef: { name: configMap, optional } }] });
const configMap = (name: string): ResourceMapObjectRef => ({
  kind: "ConfigMap",
  apiVersion: "v1",
  name,
  namespace: "shop",
});

interface Options {
  /** The names that arrived, by the kind and the namespace of their list. */
  readonly names?: Partial<Record<string, readonly string[]>>;
  /** The objects that the map was asked for. */
  readonly refs?: readonly ResourceMapObjectRef[];
  /** What an extension says that the objects of its kind are connected with. */
  readonly relate?: () => ResourceMapRelated[];
}

const read = (objects: KubeObject[], { names = {}, refs, relate }: Options = {}) => {
  const graph = buildGraph({
    objects,
    refs,
    referenceKinds: new Set(["/ConfigMap", "/Secret"]),
    isListed: (kindKey) => kindKey === "/Service",
    readers: readersOf([{ kind: "Release", apiVersion: "example.com/v1", relate }], (failure) => {
      throw failure.error;
    }),
    linkOf: ({ name }) => `/${name}`,
  });
  const askedIds = refs?.map(nodeId);
  const part = askedIds ? reachAround(graph, askedIds) : graph;
  const neededIds = neededIdsOf(part, askedIds);
  const marked = markMissing(part, neededIds, (list) => {
    const known = names[keyOfNameList(list)];

    return known && new Set(known);
  });

  return { graph: marked, lists: neededNameListsOf(part, neededIds).map((list: NameList) => keyOfNameList(list)) };
};
const missingOf = (...params: Parameters<typeof read>) =>
  [...read(...params).graph.nodes.values()]
    .filter(({ placeholder }) => placeholder === "missing")
    .map(({ kind, name }) => `${kind} ${name}`)
    .sort();
const none = { "ConfigMap/shop": [], "Secret/shop": [] };

describe("what does not exist on a resource map", () => {
  it("is a ConfigMap that is not among the names of its namespace, and has no details", () => {
    const { graph } = read([workload("web", envFrom("gone")), workload("api", envFrom("there"))], {
      names: { "ConfigMap/shop": ["there"] },
    });

    expect(graph.nodes.get(nodeId(configMap("gone")))).toMatchObject({
      placeholder: "missing",
      health: "error",
      selfLink: undefined,
    });
    expect(graph.nodes.get(nodeId(configMap("there")))).toMatchObject({
      placeholder: "reference",
      health: "unknown",
      selfLink: "/there",
    });
  });

  it("is not told before the names of the namespace are known, whatever is known of others", () => {
    const objects = [workload("web", envFrom("gone")), workload("web", envFrom("gone"), "other")];

    expect(missingOf(objects)).toEqual([]);
    expect(missingOf(objects, { names: { "ConfigMap/other": [], "Secret/shop": [] } })).toEqual(["ConfigMap gone"]);
  });

  it.each([
    ["envFrom", (optional?: boolean) => container({ envFrom: [{ secretRef: { name: "a", optional } }] })],
    [
      "env",
      (optional?: boolean) =>
        container({ env: [{ name: "A", valueFrom: { secretKeyRef: { name: "a", key: "k", optional } } }] }),
    ],
    [
      "env of an init container",
      (optional?: boolean) => ({
        initContainers: [{ env: [{ name: "A", valueFrom: { secretKeyRef: { name: "a", key: "k", optional } } }] }],
      }),
    ],
    ["a volume", (optional?: boolean) => ({ volumes: [{ name: "v", secret: { secretName: "a", optional } }] })],
    [
      "a projected volume",
      (optional?: boolean) => ({
        volumes: [{ name: "v", projected: { sources: [{ secret: { name: "a", optional } }] } }],
      }),
    ],
  ])("is a Secret that %s names, unless it is optional there", (_, podSpec) => {
    expect(missingOf([workload("web", podSpec())], { names: none })).toEqual(["Secret a"]);
    expect(missingOf([workload("web", podSpec(false))], { names: none })).toEqual(["Secret a"]);
    expect(missingOf([workload("web", podSpec(true))], { names: none })).toEqual([]);
    // Nothing would come of its list.
    expect(read([workload("web", podSpec(true))]).lists).toEqual([]);
  });

  it.each([
    ["env", (optional?: boolean) => container({ env: [{ valueFrom: { configMapKeyRef: { name: "a", optional } } }] })],
    ["a volume", (optional?: boolean) => ({ volumes: [{ name: "v", configMap: { name: "a", optional } }] })],
    [
      "a projected volume",
      (optional?: boolean) => ({
        volumes: [{ name: "v", projected: { sources: [{ configMap: { name: "a", optional } }] } }],
      }),
    ],
  ])("is a ConfigMap that %s names, unless it is optional there", (_, podSpec) => {
    expect(missingOf([workload("web", podSpec())], { names: none })).toEqual(["ConfigMap a"]);
    expect(missingOf([workload("web", podSpec(true))], { names: none })).toEqual([]);
  });

  it("is what one workload needs and another one, or another reference of it, names as optional", () => {
    const [needed, optional] = [envFrom("a"), envFrom("a", true)];

    expect(missingOf([workload("one", needed), workload("two", optional)], { names: none })).toEqual(["ConfigMap a"]);
    expect(missingOf([workload("two", optional), workload("one", needed)], { names: none })).toEqual(["ConfigMap a"]);

    const refs = [{ configMapRef: { name: "a" } }, { configMapRef: { name: "a", optional: true } }];

    for (const envFrom of [refs, refs.toReversed()]) {
      expect(missingOf([workload("web", container({ envFrom }))], { names: none })).toEqual(["ConfigMap a"]);
    }
  });

  it("counts only the references that are on the map", () => {
    const [one, two] = [workload("one", envFrom("a", true)), workload("two", envFrom("a"))];
    const around = (name: string) => ({
      names: none,
      refs: [{ kind: "Deployment", apiVersion: "apps/v1", name, namespace: "shop" }],
    });

    expect(missingOf([one, two], around("one"))).toEqual([]);
    expect(missingOf([one, two], around("two"))).toEqual(["ConfigMap a"]);
  });

  it("is a Secret for the images, for the volume of a driver, and for the certificate of an Ingress", () => {
    expect(
      missingOf(
        [
          workload("web", {
            imagePullSecrets: [{ name: "registry" }],
            volumes: [
              { name: "a", csi: { driver: "example.com", nodePublishSecretRef: { name: "driver" } } },
              { name: "b", azureFile: { secretName: "share" } },
              { name: "c", flexVolume: { secretRef: { name: "flex" } } },
            ],
          }),
          object("ServiceAccount", "v1", "web", { secrets: [{ name: "token" }] }),
          Object.assign(object("ServiceAccount", "v1", "puller"), { imagePullSecrets: [{ name: "account-registry" }] }),
          object("Ingress", "networking.k8s.io/v1", "web", {
            spec: { tls: [{ secretName: "tls" }, { hosts: ["a"] }] },
          }),
        ],
        { names: none },
      ),
    ).toEqual([
      "Secret account-registry",
      "Secret driver",
      "Secret flex",
      "Secret registry",
      "Secret share",
      "Secret tls",
    ]);
  });

  it("is not what a pod or a job named that has ended", () => {
    const pod = (phase: string) => object("Pod", "v1", "once", { spec: envFrom("a"), status: { phase } });
    const job = (type: string) =>
      object("Job", "batch/v1", "once", {
        spec: { template: { spec: envFrom("a") } },
        status: { conditions: [{ type, status: "True" }] },
      });

    expect(missingOf([pod("Pending")], { names: none })).toEqual(["ConfigMap a"]);
    expect(missingOf([pod("Succeeded")], { names: none })).toEqual([]);
    // It can have failed for want of it.
    expect(missingOf([job("Failed")], { names: none })).toEqual(["ConfigMap a"]);
    expect(missingOf([job("Complete")], { names: none })).toEqual([]);
    expect(read([job("Complete")], { names: none }).graph.nodes.has(nodeId(configMap("a")))).toBe(true);
  });

  it("is an object that the map was asked for", () => {
    expect(missingOf([], { names: none, refs: [configMap("a")] })).toEqual(["ConfigMap a"]);
    expect(missingOf([], { names: { "ConfigMap/shop": ["a"] }, refs: [configMap("a")] })).toEqual([]);
  });

  describe("among what an extension names", () => {
    const release = object("Release", "example.com/v1", "web");
    const names = none;

    it("is a ConfigMap, in both directions, unless the extension calls it optional", () => {
      for (const direction of [undefined, "to", "from"] as const) {
        const to = { ref: configMap("values"), direction };

        expect(missingOf([release], { names, relate: () => [to] })).toEqual(["ConfigMap values"]);
        expect(missingOf([release], { names, relate: () => [{ ...to, optional: true }] })).toEqual([]);
      }
    });

    it("is what any of the relations with one object needs", () => {
      const [needed, optional] = [{ ref: configMap("a") }, { ref: configMap("a"), optional: true }];

      expect(missingOf([release], { names, relate: () => [needed, optional] })).toEqual(["ConfigMap a"]);
      expect(missingOf([release], { names, relate: () => [optional, needed] })).toEqual(["ConfigMap a"]);
      expect(missingOf([release], { names, relate: () => [optional, optional] })).toEqual([]);
    });

    it("is an object of a kind that is loaded, unless it is optional", () => {
      const service = { kind: "Service", apiVersion: "v1", name: "gone", namespace: "shop" };
      const nodeOf = (optional: boolean) =>
        read([release], { relate: () => [{ ref: service, optional }] }).graph.nodes.get(nodeId(service));

      expect(nodeOf(false)).toMatchObject({ placeholder: "missing", health: "error" });
      expect(nodeOf(true)).toMatchObject({ placeholder: "reference", health: "unknown" });
    });

    it("is not told of one without a namespace, which no list has", () => {
      const { graph, lists } = read([release], {
        names,
        relate: () => [{ ref: { ...configMap("a"), namespace: undefined } }],
      });

      expect(lists).toEqual([]);
      expect(graph.nodes.get("/ConfigMap//a")).toMatchObject({ placeholder: "reference" });
    });
  });

  it("needs each list once, and only of the namespaces that are named", () => {
    expect(
      read([
        workload("web", envFrom("a")),
        workload("api", envFrom("b")),
        workload("web", container({ envFrom: [{ secretRef: { name: "c" } }] }), "other"),
        workload("plain", container({}), "third"),
      ]).lists,
    ).toEqual(["ConfigMap/shop", "Secret/other"]);
  });
});
