/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { isOnlyConnectedBinding } from "./access-control/is-only-connected-binding";
import { buildGraph } from "./build-graph";
import { readersOf } from "./kind-readers";
import { nodeId, refOf } from "./object-ref";
import { reachFrom } from "./reach";
import { selectView } from "./select-view";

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

const build = (objects: KubeObject[], input: Partial<GraphInput> = {}) =>
  buildGraph({
    objects,
    referenceKinds: new Set(),
    isListed: () => true,
    hiddenKinds: new Set(["apps/ReplicaSet", "batch/Job"]),
    ...input,
  });
const missingOf = (...params: Parameters<typeof build>) =>
  [...build(...params).nodes.values()]
    .filter(({ placeholder }) => placeholder === "missing")
    .map(({ kind, name }) => `${kind} ${name}`)
    .sort();
const linesOf = (...params: Parameters<typeof build>) => {
  const { nodes, edges } = build(...params);

  return edges.map(({ source, label, target }) => `${nodes.get(source)?.name} ${label} ${nodes.get(target)?.name}`);
};

const rbac = "rbac.authorization.k8s.io/v1";
const using = (claim: string, serviceAccountName = "app") => ({
  serviceAccountName,
  volumes: [{ persistentVolumeClaim: { claimName: claim } }],
});
const claim = (name: string, spec: object = {}) => object("PersistentVolumeClaim", "v1", name, { spec });
const account = (name: string) => object("ServiceAccount", "v1", name);
const ingress = (name: string, ...services: string[]) =>
  object("Ingress", "networking.k8s.io/v1", name, {
    spec: { rules: [{ http: { paths: services.map((service) => ({ backend: { service: { name: service } } })) } }] },
  });
const binding = (name: string, role: string, accounts: string[], labels?: object) =>
  Object.assign(object("RoleBinding", rbac, name, { labels }), {
    roleRef: { kind: "Role", name: role },
    subjects: accounts.map((name) => ({ kind: "ServiceAccount", name, namespace: name === "far" ? "infra" : "shop" })),
  });

describe("the relations of the built-in kinds on a resource map", () => {
  it("draws the account and the claim that a workload names and that do not exist", () => {
    const web = object("Deployment", "apps/v1", "web", {
      spec: { replicas: 0, template: { spec: using("gone", "nobody") } },
    });

    expect(missingOf([web])).toEqual(["PersistentVolumeClaim gone", "ServiceAccount nobody"]);
    expect(build([web]).nodes.get("/PersistentVolumeClaim/shop/gone")).toMatchObject({ health: "error" });
    expect(missingOf([web, claim("gone"), account("nobody")])).toEqual([]);
    expect(missingOf([web], { isListed: (kind) => kind !== "/ServiceAccount" })).toEqual([
      "PersistentVolumeClaim gone",
    ]);
  });

  it("finds a ConfigMap and a Secret in every place that a pod spec names them in, each once, with a link", () => {
    const spec = {
      initContainers: [{ envFrom: [{ configMapRef: { name: "init" } }] }],
      containers: [
        {
          env: [
            { name: "A", valueFrom: { configMapKeyRef: { name: "env", key: "a" } } },
            { name: "B", valueFrom: { configMapKeyRef: { name: "env", key: "b" } } },
            { name: "C", valueFrom: { secretKeyRef: { name: "password", key: "c" } } },
            { name: "D", value: "plain" },
          ],
        },
      ],
      volumes: [
        { configMap: { name: "files" } },
        { secret: { secretName: "certificate" } },
        { projected: { sources: [{ configMap: { name: "part" } }, { secret: { name: "token" } }] } },
      ],
    };
    const { nodes, edges } = build([object("Deployment", "apps/v1", "web", { spec: { template: { spec } } })], {
      referenceKinds: new Set(["/ConfigMap", "/Secret"]),
      isListed: () => false,
      linkOf: ({ kind, namespace, name }) => `/${kind}/${namespace}/${name}`,
    });

    expect(edges.map(({ target }) => target)).toEqual([
      "/ConfigMap/shop/files",
      "/Secret/shop/certificate",
      "/ConfigMap/shop/part",
      "/Secret/shop/token",
      "/ConfigMap/shop/init",
      "/ConfigMap/shop/env",
      "/Secret/shop/password",
    ]);
    expect(nodes.get("/Secret/shop/token")).toMatchObject({
      placeholder: "reference",
      health: "unknown",
      selfLink: "/Secret/shop/token",
    });
  });

  it("does not look for what a pod used that has ended", () => {
    const run = (phase: string) => object("Pod", "v1", "run", { spec: using("gone"), status: { phase } });

    expect(missingOf([account("app"), run("Succeeded")])).toEqual([]);
    expect(missingOf([account("app"), run("Pending")])).toEqual(["PersistentVolumeClaim gone"]);
    expect(linesOf([account("app"), claim("gone"), run("Succeeded")])).toContain("run uses gone");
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
      owned(object("Pod", "v1", "import-1", { spec: using("files") }), job as any),
    ];

    expect(linesOf(objects).filter((line) => /data|files/.test(line))).toEqual([
      "db-1 uses data",
      "import-1 uses files",
    ]);
  });

  it("connects a StatefulSet with the claims that it keeps while it is scaled down", () => {
    const database = object("StatefulSet", "apps/v1", "db", {
      spec: { replicas: 0, volumeClaimTemplates: [{ metadata: { name: "data" } }] },
    });

    expect(linesOf([database, claim("data-db-0"), claim("data-db-old")])).toEqual(["db keeps data-db-0"]);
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
    expect(reachFrom(build(objects), [{ kind: "RoleBinding", apiVersion: rbac }]).nodes.size).toBe(4);
  });

  it("does not miss the accounts of the bindings that Kubernetes makes in every cluster", () => {
    const builtIn = { "kubernetes.io/bootstrapping": "rbac-defaults" };
    const objects = [
      object("Role", rbac, "leader", { labels: builtIn }),
      account("known"),
      binding("leader", "leader", ["known", "scheduler"], builtIn),
    ];

    expect(missingOf(objects)).toEqual([]);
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
      clusterBinding("masters", [{ kind: "Group", name: "masters" }], {
        "kubernetes.io/bootstrapping": "rbac-defaults",
      }),
      clusterBinding("operator", [{ kind: "ServiceAccount", name: "app", namespace: "shop" }]),
    ];
    const { mainKinds, isShownAlone } = readersOf(
      [
        { kind: "ServiceAccount", apiVersion: "v1" },
        { kind: "ClusterRoleBinding", apiVersion: rbac, onlyConnected: isOnlyConnectedBinding },
        { kind: "ClusterRole", apiVersion: rbac, onlyConnected: true },
      ],
      ({ error }) => {
        throw error;
      },
    );
    const graph = build(objects, { referenceKinds: new Set(["rbac.authorization.k8s.io/Group"]) });
    const shownOn = (isWholeCluster: boolean) => {
      const alone = objects.filter((each) => isShownAlone(each, { isWholeCluster })).map((each) => nodeId(refOf(each)));

      return [...reachFrom(graph, mainKinds, alone).nodes.values()].map(({ kind, name }) => `${kind} ${name}`).sort();
    };

    expect(shownOn(false)).toEqual(["ClusterRole cluster-admin", "ClusterRoleBinding operator", "ServiceAccount app"]);
    expect(shownOn(true)).toEqual([
      "ClusterRole cluster-admin",
      "ClusterRoleBinding admins",
      "ClusterRoleBinding operator",
      "Group admins",
      "ServiceAccount app",
    ]);
  });

  it("does not take what is in a namespace that is not selected for missing", () => {
    const objects = [object("Role", rbac, "reader"), binding("remote", "reader", ["far"])];

    expect(missingOf(objects, { namespaces: new Set(["shop"]) })).toEqual([]);
    expect(missingOf(objects)).toEqual(["ServiceAccount far"]);
  });

  it("draws the Service that an Ingress names and that does not exist, that of its default backend included", () => {
    const graph = build([ingress("web", "gone")]);
    const fallback = object("Ingress", "networking.k8s.io/v1", "fallback", {
      spec: { defaultBackend: { service: { name: "default" } } },
    });

    expect(graph.edges).toEqual([
      { source: "networking.k8s.io/Ingress/shop/web", target: "/Service/shop/gone", label: "routes to" },
    ]);
    expect(reachFrom(graph, [{ kind: "Service", apiVersion: "v1" }]).nodes.size).toBe(2);
    expect(linesOf([fallback])).toEqual(["fallback routes to default"]);
  });

  it("does not take a Service for missing when the Services could not be listed", () => {
    expect(build([ingress("web", "denied")], { isListed: (kind) => kind !== "/Service" }).nodes.size).toBe(1);
  });

  it("connects a Service with a workload that is scaled to zero", () => {
    const labels = { app: "asleep" };
    const objects = [
      object("Service", "v1", "asleep", { spec: { selector: labels } }),
      object("Deployment", "apps/v1", "asleep", {
        spec: { replicas: 0, template: { metadata: { labels: { ...labels, version: "2" } } } },
      }),
    ];

    expect(
      selectView(build(objects, { isListed: () => false }), {
        hiddenKinds: new Set(),
        expanded: new Set(),
        maxNodes: 300,
      }).edges,
    ).toMatchObject([{ source: "/Service/shop/asleep", target: "apps/Deployment/shop/asleep" }]);
  });
});
