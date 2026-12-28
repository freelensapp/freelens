/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { expectsOfBinding, expectsOfRole, isOnlyConnectedBinding } from "./access-control/access-control-expectations";
import { buildGraph } from "./build-graph";
import { contentOf } from "./kinds";
import { expectsOfIngress, expectsOfService } from "./network/network-expectations";
import { reachFrom, shownAlone } from "./reach";
import { selectView } from "./select-view";
import { expectsOfClaim } from "./storage/storage-expectations";
import { expectsOfDaemonSet, expectsOfReplicas } from "./workloads/workloads-expectations";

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

const rbac = "rbac.authorization.k8s.io/v1";
const builtIn = { "kubernetes.io/bootstrapping": "rbac-defaults" };
const workloadKinds: ResourceMapKind[] = [
  { kind: "Deployment", apiVersion: "apps/v1", expects: expectsOfReplicas },
  { kind: "StatefulSet", apiVersion: "apps/v1", expects: expectsOfReplicas },
  { kind: "DaemonSet", apiVersion: "apps/v1", expects: expectsOfDaemonSet },
  { kind: "PersistentVolumeClaim", apiVersion: "v1", expects: expectsOfClaim },
  { kind: "RoleBinding", apiVersion: rbac, expects: expectsOfBinding },
  { kind: "Role", apiVersion: rbac, expects: expectsOfRole },
];
const buildHost = (objects: KubeObject[], input: Partial<GraphInput> = {}) =>
  build(objects, {
    expectations: contentOf(workloadKinds, {
      onError: (reader, error) => {
        throw error;
      },
    }).expectations,
    relations: [],
    hiddenKinds: new Set(["apps/ReplicaSet", "batch/Job"]),
    ...input,
  });
const hintsOf = (...params: Parameters<typeof buildHost>) =>
  Object.fromEntries(
    [...buildHost(...params).nodes.values()].flatMap(({ name, gaps }) =>
      gaps ? [[name, [gaps.before?.text, gaps.after?.text].filter(Boolean).join()]] : [],
    ),
  );
const missingOf = (...params: Parameters<typeof buildHost>) =>
  [...buildHost(...params).nodes.values()]
    .filter(({ placeholder }) => placeholder === "missing")
    .map(({ kind, name }) => `${kind} ${name}`)
    .sort();
const linesOf = (...params: Parameters<typeof buildHost>) => {
  const { nodes, edges } = buildHost(...params);

  return edges.map(({ source, label, target }) => `${nodes.get(source)?.name} ${label} ${nodes.get(target)?.name}`);
};
const owned = (child: KubeObject, { kind, metadata: { name, uid } }: { kind: string; metadata: any }) => {
  child.metadata.ownerReferences = [{ apiVersion: "apps/v1", kind, name, uid } as any];

  return child;
};
const using = (claim: string, serviceAccountName = "app") => ({
  serviceAccountName,
  volumes: [{ persistentVolumeClaim: { claimName: claim } }],
});
const claim = (name: string, spec: object = {}) => object("PersistentVolumeClaim", "v1", name, { spec });
const account = (name: string) => object("ServiceAccount", "v1", name);
const binding = (name: string, role: string, accounts: string[], labels?: object) =>
  Object.assign(object("RoleBinding", rbac, name, { labels }), {
    roleRef: { kind: "Role", name: role },
    subjects: accounts.map((name) => ({ kind: "ServiceAccount", name, namespace: name === "far" ? "infra" : "shop" })),
  });

describe("what the workloads, the volumes and the roles of a resource map miss", () => {
  it("draws the account and the claim that a workload names and that do not exist", () => {
    const web = object("Deployment", "apps/v1", "web", {
      spec: { replicas: 0, template: { spec: using("gone", "nobody") } },
    });

    expect(missingOf([web])).toEqual(["PersistentVolumeClaim gone", "ServiceAccount nobody"]);
    expect(missingOf([web, claim("gone"), account("nobody")])).toEqual([]);
    expect(missingOf([web], { isListed: (kind) => kind !== "/ServiceAccount" })).toEqual([
      "PersistentVolumeClaim gone",
    ]);
  });

  it("does not look for what a pod used that has ended", () => {
    const run = (phase: string) => object("Pod", "v1", "run", { spec: using("gone"), status: { phase } });

    expect(missingOf([account("app"), run("Succeeded")])).toEqual([]);
    expect(missingOf([account("app"), run("Pending")])).toEqual(["PersistentVolumeClaim gone"]);
    expect(hintsOf([account("app"), claim("gone"), run("Succeeded")])).toEqual({});
  });

  it("takes what a pod uses from the pod when its owner is not on the map", () => {
    const database = { kind: "Database", metadata: { name: "db", uid: "not loaded" } };
    const job = object("Job", "batch/v1", "import", { spec: { template: { spec: using("files") } } });
    const objects = [
      account("app"),
      claim("data"),
      claim("files"),
      job,
      owned(object("Pod", "v1", "db-1", { spec: using("data") }), database),
      owned(object("Pod", "v1", "import-1", { spec: using("files") }), job),
    ];

    expect(hintsOf(objects)).toEqual({});
    expect(linesOf(objects).filter((line) => /data|files/.test(line))).toEqual([
      "db-1 uses data",
      "import-1 uses files",
    ]);
  });

  it("marks a workload without the pods that it wants, over the hidden ReplicaSet", () => {
    const workload = (kind: string, name: string, fields: object) => object(kind, "apps/v1", name, fields);
    const denied = workload("Deployment", "denied", { spec: { replicas: 2 } });
    const fine = workload("Deployment", "fine", { spec: { replicas: 1 } });
    const [deniedSet, fineSet] = [denied, fine].map((owner) =>
      owned(workload("ReplicaSet", `${owner.getName()}-abc`, {}), owner as any),
    );

    expect(
      hintsOf([
        denied,
        deniedSet,
        fine,
        fineSet,
        owned(object("Pod", "v1", "fine-abc-1"), fineSet as any),
        workload("StatefulSet", "asleep", { spec: { replicas: 0 } }),
        workload("DaemonSet", "nowhere", { status: { desiredNumberScheduled: 0 } }),
        workload("DaemonSet", "everywhere", { status: { desiredNumberScheduled: 3 } }),
      ]),
    ).toEqual({ denied: "no pods", everywhere: "no pods" });
  });

  it("marks a claim that nothing uses, unless something keeps it", () => {
    const database = object("StatefulSet", "apps/v1", "db", {
      spec: { replicas: 0, volumeClaimTemplates: [{ metadata: { name: "data" } }] },
    });
    const objects = [
      database,
      claim("data-db-0"),
      claim("data-db-old"),
      owned(claim("data-of-operator"), { kind: "Database", metadata: { name: "x", uid: "x" } }),
    ];

    expect(hintsOf(objects)).toEqual({ "data-db-old": "no pod" });
    expect(linesOf(objects)).toEqual(["db keeps data-db-0"]);
  });

  it("draws the class of a claim that waits for it, and not that of a volume made by hand", () => {
    const volume = object("PersistentVolume", "v1", "disk", { namespace: null, spec: { storageClassName: "manual" } });

    expect(missingOf([claim("bound", { storageClassName: "manual", volumeName: "disk" }), volume])).toEqual([]);
    expect(missingOf([claim("waiting", { storageClassName: "fats" })])).toEqual(["StorageClass fats"]);
    expect(missingOf([claim("lost", { storageClassName: "fast", volumeName: "gone" })])).toEqual([
      "PersistentVolume gone",
    ]);
  });

  it("draws the claim that a released volume belonged to, and not a new one of its name", () => {
    const volume = (phase: string) =>
      object("PersistentVolume", "v1", "disk", {
        namespace: null,
        spec: { claimRef: { name: "data", namespace: "shop" } },
        status: { phase },
      });

    expect(linesOf([volume("Released")])).toEqual(["data was bound to disk"]);
    expect(linesOf([volume("Available")])).toEqual([]);
    expect(linesOf([volume("Released"), claim("data")])).toEqual([]);
    expect(linesOf([volume("Released")], { namespaces: new Set(["other"]) })).toEqual([]);
  });

  it("draws the role and the accounts that a binding names and that do not exist", () => {
    const objects = [account("app"), binding("web", "reader", ["app", "gone"])];

    expect(missingOf(objects)).toEqual(["Role reader", "ServiceAccount gone"]);
    expect(reachFrom(buildHost(objects), [{ kind: "RoleBinding", apiVersion: rbac }]).nodes.size).toBe(4);
  });

  it("marks a role without a binding, and a binding of nobody", () => {
    const role = (name: string, labels?: object) => object("Role", rbac, name, { labels });

    expect(hintsOf([role("reader"), role("unused"), role("system", builtIn), binding("empty", "reader", [])])).toEqual({
      empty: "no subject",
      unused: "no binding",
    });
  });

  it("does not miss the accounts of the bindings that Kubernetes makes in every cluster", () => {
    const objects = [
      object("Role", rbac, "leader", { labels: builtIn }),
      account("known"),
      binding("leader", "leader", ["known", "scheduler"], builtIn),
    ];

    expect(missingOf(objects)).toEqual([]);
    expect(hintsOf(objects)).toEqual({});
    expect(linesOf(objects)).toEqual(["known is in leader", "leader grants leader"]);
  });

  it("shows the cluster bindings of users and groups on the map of the whole cluster only", () => {
    const clusterBinding = (name: string, subjects: object[], labels?: object) =>
      Object.assign(object("ClusterRoleBinding", rbac, name, { namespace: null, labels }), {
        roleRef: { kind: "ClusterRole", name: "cluster-admin" },
        subjects,
      });
    const objects = [
      account("app"),
      object("ClusterRole", rbac, "cluster-admin", { namespace: null }),
      clusterBinding("admins", [{ kind: "Group", name: "admins" }]),
      clusterBinding("masters", [{ kind: "Group", name: "masters" }], builtIn),
      clusterBinding("nobody", []),
      clusterBinding("operator", [{ kind: "ServiceAccount", name: "app", namespace: "shop" }]),
    ];
    const { mainKinds, scopes, expectations } = contentOf(
      [
        { kind: "ServiceAccount", apiVersion: "v1" },
        {
          kind: "ClusterRoleBinding",
          apiVersion: rbac,
          onlyConnected: isOnlyConnectedBinding,
          expects: expectsOfBinding,
        },
        { kind: "ClusterRole", apiVersion: rbac, onlyConnected: true },
      ],
      {
        onError: (reader, error) => {
          throw error;
        },
      },
    );
    const graph = buildHost(objects, { expectations, referenceKinds: new Set(["rbac.authorization.k8s.io/Group"]) });
    const shownOn = (isWholeCluster: boolean) =>
      [...reachFrom(graph, mainKinds, shownAlone(objects, scopes, { isWholeCluster })).nodes.values()]
        .map(({ kind, name, gaps }) => [kind, name, gaps?.before?.text].filter(Boolean).join(" "))
        .sort();

    expect(shownOn(false)).toEqual(["ClusterRole cluster-admin", "ClusterRoleBinding operator", "ServiceAccount app"]);
    expect(shownOn(true)).toEqual([
      "ClusterRole cluster-admin",
      "ClusterRoleBinding admins",
      "ClusterRoleBinding nobody no subject",
      "ClusterRoleBinding operator",
      "Group admins",
      "ServiceAccount app",
    ]);
  });

  it("names the account in a namespace that is not selected", () => {
    const objects = [object("Role", rbac, "reader"), binding("remote", "reader", ["far"])];

    expect(hintsOf(objects, { namespaces: new Set(["shop"]) })).toEqual({ remote: "ServiceAccount in infra" });
    expect(missingOf(objects, { namespaces: new Set(["shop"]) })).toEqual([]);
  });
});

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
