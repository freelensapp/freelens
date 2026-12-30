/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { buildGraph } from "./build-graph";
import { mapObjectsOf } from "./map-objects";
import { nodeId } from "./object-ref";
import { reachAround } from "./reach";
import { resolveKinds } from "./source";

import type { ResourceMapExpand } from "./reach";

const object = (
  kind: string,
  apiVersion: string,
  name: string,
  { namespace = "shop", owner, labels, ...rest }: any = {},
) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: {
      name,
      namespace,
      labels,
      uid: `${kind}-${name}`,
      resourceVersion: "1",
      selfLink: "/",
      ownerReferences: owner && [{ apiVersion: "v1", kind: owner.kind, name: owner.getName(), uid: owner.getId() }],
    },
    ...rest,
  } as any);
const rbac = "rbac.authorization.k8s.io/v1";
const deployment = { kind: "Deployment", apiVersion: "apps/v1", name: "web", namespace: "shop" };

describe("the objects that a resource map is asked for", () => {
  it("are looked for in their namespaces, whatever is selected", () => {
    const { refs, namespaces } = mapObjectsOf(
      [deployment, { ...deployment, namespace: "infra" }, object("Service", "v1", "web"), { ...deployment, kind: "X" }],
      "none",
    );

    expect(namespaces).toEqual(["infra", "shop"]);
    expect(refs[2]).toEqual({ kind: "Service", apiVersion: "v1", name: "web", namespace: "shop" });
  });

  it("bring the namespace of the claim of a volume, and those of the accounts of a binding", () => {
    const volume = object("PersistentVolume", "v1", "disk", {
      namespace: null,
      spec: { claimRef: { name: "data", namespace: "infra" } },
    });
    const binding = Object.assign(object("RoleBinding", rbac, "web"), {
      subjects: [
        { kind: "ServiceAccount", name: "app", namespace: "infra" },
        { kind: "Group", name: "people" },
      ],
    });
    const namespacesOf = (each: KubeObject, expand: ResourceMapExpand) => mapObjectsOf([each], expand).namespaces;

    expect(namespacesOf(volume, "related")).toEqual(["infra"]);
    expect(namespacesOf(binding, "related")).toEqual(["infra", "shop"]);
    expect(namespacesOf(binding, "none")).toEqual(["shop"]);
  });

  it("are of kinds that the map loads, with the pods of a workload when it shows more than the workload", () => {
    const kindsOf = (expand: ResourceMapExpand) =>
      resolveKinds([], mapObjectsOf([deployment], expand)).loadedKinds.map(({ kind }) => kind);
    const secret = { kind: "Secret", apiVersion: "v1", name: "password", namespace: "shop" };

    expect(kindsOf("none")).toEqual(["Deployment"]);
    expect(kindsOf("owned")).toEqual(["Deployment", "Pod", "ReplicaSet"]);
    expect(resolveKinds([], mapObjectsOf([secret], "related"))).toMatchObject({
      loadedKinds: [],
      referenceKinds: new Set(["/Secret"]),
    });
  });

  it("are told apart when they do not exist and when they could not be read", () => {
    const { nodes } = buildGraph({
      objects: [],
      refs: [deployment, { kind: "Service", apiVersion: "v1", name: "denied", namespace: "shop" }],
      referenceKinds: new Set(),
      isListed: (kind) => kind === "apps/Deployment",
    });

    expect([...nodes.values()].map(({ name, placeholder }) => [name, placeholder])).toEqual([
      ["web", "missing"],
      ["denied", "unreadable"],
    ]);
  });
});

describe("what a resource map finds around an object", () => {
  const web = object("Deployment", "apps/v1", "web", {
    spec: { template: { spec: { volumes: [{ secret: { secretName: "password" } }] } } },
  });
  const pods = ["web-1", "web-2"].map((name) => object("Pod", "v1", name, { owner: web, labels: { app: "web" } }));
  const service = object("Service", "v1", "web", { spec: { selector: { app: "web" } } });
  const other = object("Deployment", "apps/v1", "other", { spec: web.spec });
  const graph = buildGraph({
    objects: [web, ...pods, service, other],
    referenceKinds: new Set(["/Secret"]),
    isListed: () => true,
  });
  const around = (kind: string, apiVersion: string, name: string, expand?: ResourceMapExpand) =>
    [...reachAround(graph, [nodeId({ kind, apiVersion, name, namespace: "shop" })], expand).nodes.values()]
      .map((node) => `${node.kind} ${node.name}`)
      .filter((name) => !name.startsWith("ServiceAccount"))
      .sort();

  it("is as much as it is asked for", () => {
    expect(around("Deployment", "apps/v1", "web", "none")).toEqual(["Deployment web"]);
    expect(around("Deployment", "apps/v1", "web", "owned")).toEqual(["Deployment web", "Pod web-1", "Pod web-2"]);
    expect(around("Deployment", "apps/v1", "web", "related")).toEqual([
      "Deployment web",
      "Pod web-1",
      "Pod web-2",
      "Secret password",
      "Service web",
    ]);
  });

  it("is the workload of a pod with what it uses, and not the other pods of it", () => {
    expect(around("Pod", "v1", "web-1")).toEqual(["Deployment web", "Pod web-1", "Secret password", "Service web"]);
    expect(around("Service", "v1", "web")).toEqual([
      "Deployment web",
      "Pod web-1",
      "Pod web-2",
      "Secret password",
      "Service web",
    ]);
  });
});
