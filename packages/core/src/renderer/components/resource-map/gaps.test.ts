/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { expectsOfBinding, expectsOfRole } from "./access-control/access-control-expectations";
import { buildGraph } from "./build-graph";
import { isToCheck } from "./gaps";
import { readersOf } from "./kind-readers";
import { expectsOfIngress, expectsOfService } from "./network/network-expectations";
import { expectsOfClaim } from "./storage/storage-expectations";
import { expectsOfDaemonSet, expectsOfReplicas } from "./workloads/workloads-expectations";

import type { GraphInput } from "./types";

const object = (kind: string, apiVersion: string, name: string, { namespace = "shop", labels, ...rest }: any = {}) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: { name, namespace, labels, uid: `${kind}-${namespace}-${name}`, resourceVersion: "1", selfLink: "/" },
    ...rest,
  } as any);
const owned = (child: KubeObject, { kind, metadata: { name, uid } }: { kind: string; metadata: any }) => {
  child.metadata.ownerReferences = [{ apiVersion: "apps/v1", kind, name, uid }];

  return child;
};

const rbac = "rbac.authorization.k8s.io/v1";
const gateway = { kind: "Gateway", apiVersion: "example.com/v1" };
const route = { kind: "Route", apiVersion: "example.com/v1" };
const readers = readersOf(
  [
    { ...gateway, expects: () => ({ after: { what: "route", kinds: [route], isInAnyNamespace: true } }) },
    {
      ...route,
      relate: ({ spec }) => [{ ref: { ...gateway, ...spec.gateway }, direction: "from" }],
    },
    { kind: "Ingress", apiVersion: "networking.k8s.io/v1", expects: expectsOfIngress },
    { kind: "Service", apiVersion: "v1", expects: expectsOfService },
    { kind: "Deployment", apiVersion: "apps/v1", expects: expectsOfReplicas },
    { kind: "StatefulSet", apiVersion: "apps/v1", expects: expectsOfReplicas },
    { kind: "DaemonSet", apiVersion: "apps/v1", expects: expectsOfDaemonSet },
    { kind: "PersistentVolumeClaim", apiVersion: "v1", expects: expectsOfClaim },
    { kind: "RoleBinding", apiVersion: rbac, expects: expectsOfBinding },
    { kind: "Role", apiVersion: rbac, expects: expectsOfRole },
  ],
  ({ error }) => {
    throw error;
  },
);

const build = (objects: KubeObject[], input: Partial<GraphInput> = {}) =>
  buildGraph({
    objects,
    referenceKinds: new Set(),
    isListed: () => true,
    hiddenKinds: new Set(["apps/ReplicaSet", "batch/Job"]),
    readers,
    ...input,
  });
/** What is said about each object, with an exclamation mark for what is to check. */
const gapsOf = (...params: Parameters<typeof build>) =>
  Object.fromEntries(
    [...build(...params).nodes.values()].flatMap((node) =>
      node.gaps
        ? [[node.name, `${[node.gaps.before?.text, node.gaps.after?.text].join("")}${isToCheck(node) ? "!" : ""}`]]
        : [],
    ),
  );

const ingress = (name: string, ...services: string[]) =>
  object("Ingress", "networking.k8s.io/v1", name, {
    spec: { rules: [{ http: { paths: services.map((service) => ({ backend: { service: { name: service } } })) } }] },
  });
const service = (name: string, spec: object = { selector: { app: name } }) => object("Service", "v1", name, { spec });
const pod = (name: string, fields: object = {}) => object("Pod", "v1", name, fields);
const workload = (kind: string, name: string, fields: object = {}) => object(kind, "apps/v1", name, fields);
const using = (claimName: string) => ({ volumes: [{ persistentVolumeClaim: { claimName } }] });
const claim = (name: string) => object("PersistentVolumeClaim", "v1", name, { spec: {} });
const account = (name: string) => object("ServiceAccount", "v1", name);
const role = (name: string, labels?: object) => object("Role", rbac, name, { labels });
const binding = (name: string, roleName: string, subjects: object[], labels?: object) =>
  Object.assign(object("RoleBinding", rbac, name, { labels }), {
    roleRef: { kind: "Role", name: roleName },
    subjects,
  });

describe("the missing connections of a resource map", () => {
  it("marks an Ingress without a Service and a Service without pods", () => {
    const objects = [
      ingress("empty"),
      ingress("web", "fine"),
      service("lonely"),
      service("fine"),
      pod("fine-1", { labels: { app: "fine" } }),
    ];

    expect(gapsOf(objects)).toEqual({ empty: "no Service!", lonely: "no pods!" });
    expect(build(objects).nodes.get("/Service/shop/lonely")?.gaps).toEqual({
      before: undefined,
      after: { text: "no pods", detail: "It leads to no pods", isSuspicious: true },
    });
  });

  it("does not mark an Ingress to a Service that does not exist, which is on the map as not found", () => {
    const { nodes } = build([ingress("web", "gone")]);

    expect([...nodes.values()].map((node) => [node.name, node.gaps, isToCheck(node)])).toEqual([
      ["web", undefined, false],
      ["gone", undefined, true],
    ]);
  });

  it("expects no pods of a Service that names none, and no Service of an Ingress to a resource", () => {
    const bucket = object("Ingress", "networking.k8s.io/v1", "bucket", {
      spec: { defaultBackend: { resource: { kind: "Bucket", name: "files" } } },
    });

    expect(
      gapsOf([bucket, service("manual", {}), service("dns", { type: "ExternalName", selector: { app: "none" } })]),
    ).toEqual({});
  });

  it("expects no pods of a workload that is scaled to zero, nor of the Service before it", () => {
    const asleep = workload("Deployment", "asleep", {
      spec: { replicas: 0, template: { metadata: { labels: { app: "asleep", version: "2" } } } },
    });

    expect(gapsOf([service("asleep"), asleep])).toEqual({});
  });

  it("marks a workload without the pods that it wants, over the hidden ReplicaSet", () => {
    const denied = workload("Deployment", "denied", { spec: { replicas: 2 } });
    const fine = workload("Deployment", "fine", { spec: { replicas: 1 } });
    const [deniedSet, fineSet] = [denied, fine].map((owner) =>
      owned(workload("ReplicaSet", `${owner.getName()}-abc`), owner as any),
    );

    expect(
      gapsOf([
        denied,
        deniedSet,
        fine,
        fineSet,
        owned(pod("fine-abc-1"), fineSet as any),
        workload("StatefulSet", "asleep", { spec: { replicas: 0 } }),
        workload("DaemonSet", "nowhere", { status: { desiredNumberScheduled: 0 } }),
        workload("DaemonSet", "everywhere", { status: { desiredNumberScheduled: 3 } }),
      ]),
    ).toEqual({ denied: "no pods!", everywhere: "no pods!" });
  });

  it("marks a claim that nothing uses, unless something keeps it", () => {
    const database = workload("StatefulSet", "db", {
      spec: { replicas: 0, volumeClaimTemplates: [{ metadata: { name: "data" } }] },
    });

    expect(
      gapsOf([
        database,
        claim("data-db-0"),
        claim("data-db-old"),
        owned(claim("data-of-operator"), { kind: "Database", metadata: { name: "x", uid: "x" } }),
        claim("files"),
        pod("done", { spec: using("files"), status: { phase: "Succeeded" } }),
      ]),
    ).toEqual({ "data-db-old": "no pod!" });
  });

  it("marks a role without a binding and a binding of nobody, and not those that Kubernetes makes itself", () => {
    const builtIn = { "kubernetes.io/bootstrapping": "rbac-defaults" };

    expect(
      gapsOf([
        role("reader"),
        role("unused"),
        role("system", builtIn),
        binding("empty", "reader", []),
        binding("people", "reader", [{ kind: "Group", name: "people" }]),
        binding("leader", "system", [{ kind: "ServiceAccount", name: "scheduler", namespace: "shop" }], builtIn),
        binding("nobody", "system", [], builtIn),
      ]),
    ).toEqual({ empty: "no subject!", unused: "no binding!" });
  });

  it("says nothing about a side of which it does not know all the kinds", () => {
    const objects = [service("lonely"), ingress("empty"), ingress("web", "denied")];

    expect(gapsOf(objects, { isComplete: (kind) => kind !== "apps/DaemonSet" })).toEqual({ empty: "no Service!" });
    expect(gapsOf(objects, { isListed: (kind) => kind !== "/Service" })).toEqual({ lonely: "no pods!" });
  });

  it("does not take what can be in a namespace that is not selected for missing", () => {
    const open = object(gateway.kind, gateway.apiVersion, "open");
    const routeTo = (name: string, namespace: string) =>
      object(route.kind, route.apiVersion, `to-${name}`, { spec: { gateway: { name, namespace } } });

    expect(gapsOf([open])).toEqual({ open: "no route!" });
    expect(gapsOf([open], { namespaces: new Set(["shop"]) })).toEqual({ open: "no route here" });
    expect(gapsOf([open, routeTo("open", "shop")])).toEqual({});
    expect(gapsOf([routeTo("far", "infra")], { namespaces: new Set(["shop"]) })).toEqual({
      "to-far": "Gateway in infra",
    });
  });

  it("names what is in a namespace that is not selected, without a warning", () => {
    const far = { kind: "ServiceAccount", name: "far", namespace: "infra" };
    const near = { kind: "ServiceAccount", name: "app", namespace: "shop" };
    const objects = [role("reader"), account("app"), binding("remote", "reader", [far])];
    const namespaces = new Set(["shop"]);

    expect(gapsOf(objects, { namespaces })).toEqual({ remote: "ServiceAccount in infra" });
    expect(gapsOf([...objects, binding("both", "reader", [far, near])], { namespaces })).toEqual({
      remote: "ServiceAccount in infra",
    });
    expect(gapsOf(objects)).toEqual({});
  });
});
