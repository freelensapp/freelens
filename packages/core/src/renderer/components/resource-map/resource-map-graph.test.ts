/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { buildGraph } from "./build-graph";
import { sharedLabels } from "./grouping";
import { kindKeyOf } from "./kind-key";
import { cardSize, layoutView } from "./layout";
import { nodeId } from "./object-ref";
import { reachAround, reachFrom } from "./reach";
import { selectView, type ViewOptions } from "./select-view";

import type { ResourceMapGroupBy } from "./grouping";
import type { GraphInput, GraphNode, ResourceGraph } from "./types";

const object = (
  kind: string,
  apiVersion: string,
  name: string,
  { namespace = "shop", owner, labels, spec, status }: any = {},
) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: {
      name,
      namespace,
      uid: `${kind}-${namespace}-${name}`,
      resourceVersion: "1",
      selfLink: `/${kind}/${namespace}/${name}`,
      labels,
      ownerReferences: owner && [
        { apiVersion: owner.apiVersion, kind: owner.kind, name: owner.getName(), uid: owner.getId() },
      ],
    },
    spec,
    status,
  } as any);

const running = { phase: "Running", containerStatuses: [{ ready: true }] };

const app = (name: string, { namespace = "shop", pods = 3, podStatus = running as any } = {}) => {
  const podSpec = { containers: [{ envFrom: [{ secretRef: { name: `${name}-secret` } }] }] };
  const options = { namespace, labels: { app: name } };
  const deployment = object("Deployment", "apps/v1", name, {
    ...options,
    spec: { replicas: pods, template: { spec: podSpec } },
    status: { readyReplicas: pods },
  });
  const replicaSet = object("ReplicaSet", "apps/v1", `${name}-abc`, {
    ...options,
    owner: deployment,
    spec: { replicas: pods, template: { spec: podSpec } },
    status: { readyReplicas: pods },
  });

  return [
    deployment,
    replicaSet,
    ...Array.from({ length: pods }, (_, index) =>
      object("Pod", "v1", `${name}-abc-${index}`, { ...options, owner: replicaSet, spec: podSpec, status: podStatus }),
    ),
    object("Service", "v1", name, { namespace, spec: { selector: { app: name } } }),
  ];
};

/** The kinds of the given objects are those that the map has loaded. */
const build = (objects: KubeObject[], input: Partial<GraphInput> = {}) => {
  const listed = new Set(objects.map(kindKeyOf));

  return buildGraph({
    objects,
    referenceKinds: new Set(),
    isListed: (kindKey) => listed.has(kindKey),
    ...input,
  });
};

const options = {
  hiddenKinds: new Set(["apps/ReplicaSet"]),
  expanded: new Set<string>(),
  maxNodes: 300,
};
const id = (kind: string, apiVersion: string, name: string, namespace = "shop") =>
  nodeId({ kind, apiVersion, name, namespace });
const nodeOf = (graph: ResourceGraph, name: string) =>
  [...graph.nodes.values()].find((node) => node.name === name) as GraphNode;
const edgesOf = (edges: readonly { source: string; target: string; label: string }[]) =>
  edges.map(({ source, target, label }) => `${source} ${label} ${target}`).sort();

describe("resource map graph", () => {
  it("connects a Deployment with its pods over the hidden ReplicaSet, and collapses the pods", () => {
    const view = selectView(build(app("web")), options);

    expect(view.nodes.map(({ id, status }) => [id, status])).toEqual([
      ["apps/Deployment/shop/web", "3/3 ready"],
      ["/Service/shop/web", undefined],
      ["pods:apps/Deployment/shop/web", "3/3 ready"],
    ]);
    expect(edgesOf(view.edges)).toEqual([
      "/Service/shop/web selects apps/Deployment/shop/web",
      "apps/Deployment/shop/web owns pods:apps/Deployment/shop/web",
    ]);
    expect(view.total).toBe(5);
  });

  it("shows the pods of an owner the user opened", () => {
    const view = selectView(build(app("web")), {
      ...options,
      expanded: new Set(["pods:apps/Deployment/shop/web"]),
    });

    expect(view.nodes.filter((node) => node.kind === "Pod")).toHaveLength(3);
  });

  it("shows every pod where the pods are not collapsed, unless there are too many", () => {
    const pods = (maxNodes: number) =>
      selectView(several, { ...options, collapsePods: false, maxNodes }).nodes.filter((node) => node.kind === "Pod");

    expect(pods(300)).toHaveLength(9);
    expect(pods(10)).toHaveLength(3);
  });

  it("shows the health of the worst pod on the collapsed pods", () => {
    const waiting = { phase: "Running", containerStatuses: [{ state: { waiting: { reason: "CrashLoopBackOff" } } }] };
    const view = selectView(build(app("web", { podStatus: waiting })), options);

    expect(view.nodes.find((node) => node.type === "pods")).toMatchObject({
      health: "error",
      status: "0/3 ready",
      shortStatus: "0/3",
    });
  });

  it("draws a Secret from the references alone, once for the workload and not for each pod", () => {
    const graph = build(app("web"), { referenceKinds: new Set(["/Secret"]) });

    expect(graph.nodes.get(id("Secret", "v1", "web-secret"))).toMatchObject({ placeholder: "reference" });
    expect(edgesOf(graph.edges).filter((edge) => edge.includes("uses"))).toEqual([
      "apps/Deployment/shop/web uses /Secret/shop/web-secret",
    ]);
  });

  it("survives objects that own each other", () => {
    const one = object("Example", "example.com/v1", "one");
    const two = object("Example", "example.com/v1", "two", { owner: one });

    one.metadata.ownerReferences = [{ apiVersion: "example.com/v1", kind: "Example", name: "two", uid: two.getId() }];

    const view = selectView(build([one, two]), { ...options, hiddenKinds: new Set() });

    expect(layoutView(view).positions.size).toBe(2);
    expect(selectView(build([one, two]), { ...options, hiddenKinds: new Set(["example.com/Example"]) }).nodes).toEqual(
      [],
    );
  });

  const several = build([...app("web"), ...app("api"), ...app("web", { namespace: "other" })]);

  it("keeps every kind in its lane, in every block and namespace", () => {
    const view = selectView(
      build([
        ...app("web"),
        ...app("api", { namespace: "other" }),
        object("Ingress", "networking.k8s.io/v1", "shop", {
          spec: { defaultBackend: { service: { name: "web", port: { number: 80 } } } },
        }),
        object("Service", "v1", "alone"),
        object("CronJob", "batch/v1", "nightly"),
      ]),
      { ...options, hiddenKinds: new Set(["apps/ReplicaSet"]) },
    );
    const { positions, groups } = layoutView(view);

    for (const { title: namespace, x, lanes } of groups) {
      expect(lanes.map((lane) => lane.title)).toEqual(["Ingress", "Service", "CronJob, Deployment", "Pod"]);

      for (const node of view.nodes.filter((other) => other.namespace === namespace)) {
        expect(lanes.find((lane) => lane.title.includes(node.kind))?.x).toBe(positions.get(node.id)!.x - x);
      }
    }
  });

  it("groups the cards by their namespaces, by a label they share, or not at all", () => {
    const view = selectView(several, options);
    const groupsBy = (groupBy: ResourceMapGroupBy) => layoutView(view, { groupBy }).groups.map((group) => group.title);

    expect(groupsBy("namespace")).toEqual(["other", "shop"]);
    expect(groupsBy("none")).toEqual([]);
    expect(groupsBy("label:app")).toEqual(["api", "web"]);
  });

  it("offers the labels that objects on the map share, and not those of a kind it does not show", () => {
    const labels = { team: "shop", app: "one" };
    const graph = build([
      object("Deployment", "apps/v1", "one", { labels: { ...labels, "pod-template-hash": "abc" } }),
      object("StatefulSet", "apps/v1", "two", { labels: { team: "shop", app: "two", "pod-template-hash": "abc" } }),
      object("ReplicaSet", "apps/v1", "one-abc", { labels }),
    ]);

    expect(sharedLabels(graph)).toEqual(["app", "team"]);
    expect(sharedLabels(graph, options.hiddenKinds)).toEqual(["team"]);
  });

  it("follows the given lanes, and gives a kind in none of them a column by its relations", () => {
    const example = object("Example", "example.io/v1", "one");
    const [deployment, ...rest] = app("web");

    deployment.metadata.ownerReferences = [
      { apiVersion: "example.io/v1", kind: "Example", name: "one", uid: example.getId() },
    ];

    const view = selectView(build([example, deployment, ...rest]), options);
    const titles = layoutView(view, {
      lanes: [
        { title: "Workloads", kinds: [{ kind: "Deployment", apiVersion: "apps/v1" }] },
        { kinds: [{ kind: "Pod", apiVersion: "v1" }] },
        // Another kind of the same name, which the Service of the core group is not.
        { title: "Knative", kinds: [{ kind: "Service", apiVersion: "serving.knative.dev/v1" }] },
      ],
    }).groups[0].lanes.map((lane) => lane.title);

    expect(titles).toEqual(["Example, Service", "Workloads", "Pod"]);
  });

  it("places a card right of what points to it", () => {
    const view = selectView(several, options);
    const { positions, groups } = layoutView(view);

    for (const { source, target } of view.edges) {
      expect(positions.get(source)!.x).toBeLessThan(positions.get(target)!.x);
    }

    expect(groups.map((group) => group.title)).toEqual(["other", "shop"]);
  });

  it("places no two cards over each other, and the same nodes always alike", () => {
    const view = selectView(several, options);
    const { positions } = layoutView(view);
    const placed = [...positions.values()];

    placed.forEach((a, index) => {
      for (const b of placed.slice(index + 1)) {
        expect(Math.abs(a.x - b.x) >= cardSize.width || Math.abs(a.y - b.y) >= cardSize.height).toBe(true);
      }
    });
    expect(layoutView(selectView({ ...several, edges: [...several.edges].reverse() }, options)).positions).toEqual(
      positions,
    );
  });

  it("collapses the namespaces of a large cluster, stays below the limit and opens one", () => {
    const objects = Array.from({ length: 5000 }, (_, index) =>
      app(`app-${index}`, { namespace: `ns-${index % 200}`, pods: 7 }),
    ).flat();
    const start = performance.now();
    const graph = build(objects);
    const view = selectView(graph, options);

    layoutView(view);

    const elapsed = performance.now() - start;

    expect(objects).toHaveLength(50_000);
    expect(view.collapsed).toBe(true);
    expect(view.nodes).toHaveLength(200);
    expect(view.total).toBe(45_000);
    expect(view.omitted).toBe(0);
    // Generous for a slow runner; a quadratic lookup takes minutes.
    expect(elapsed).toBeLessThan(5_000);

    const opened = selectView(graph, { ...options, expanded: new Set(["namespace:ns-7"]) });

    expect(opened.nodes.filter((node) => node.namespace === "ns-7")).toHaveLength(75);
    expect(opened.nodes).toHaveLength(274);
  });

  describe("narrowed down to an object", () => {
    const secret = id("Secret", "v1", "web-secret");
    const secretKinds = { referenceKinds: new Set(["/Secret"]) };
    const idsOf = (graph: ResourceGraph, focusedId: string, changes: Partial<ViewOptions> = {}) =>
      selectView(graph, { ...options, focusedId, ...changes }).nodes.map((node) => node.id);

    it("shows it with its namespace opened when all around it is more than the map has room for", () => {
      const users = Array.from({ length: 40 }, (_, index) => app(`web-${index}`, { pods: 1 })).flat();

      // All of them use the same Secret.
      for (const { spec } of users as any[]) {
        if (spec?.template) spec.template.spec.containers[0].envFrom[0].secretRef.name = "web-secret";
      }

      const graph = reachAround(build([...users, ...app("other", { namespace: "other" })], secretKinds), [secret]);
      const view = selectView(graph, { ...options, maxNodes: 30, focusedId: secret });

      expect(selectView(graph, { ...options, maxNodes: 30 }).nodes.map((node) => node.id)).toEqual(["namespace:shop"]);
      expect(view.nodes.length).toBeGreaterThan(20);
      expect(view.nodes.length).toBeLessThanOrEqual(30);
      expect(view.nodes.map((node) => node.id)).toContain(secret);
      expect(view.edges.filter(({ target }) => target === secret).length).toBeGreaterThan(5);
      expect(view.omitted).toBe(view.total - view.nodes.length);
      // It would not be collapsed otherwise, so the map does not offer to do it.
      expect(
        selectView(graph, { ...options, maxNodes: 30, focusedId: secret, expanded: new Set(["namespace:shop"]) })
          .opened,
      ).toEqual(new Set());
    });

    it("shows it besides as many collapsed namespaces as the map has room for", () => {
      const accounts = Array.from({ length: 10 }, (_, index) => app(`web-${index}`, { namespace: `ns-${index}` }));
      const role = object("ClusterRole", "rbac.authorization.k8s.io/v1", "view", { namespace: null });
      const graph = build([role, ...accounts.flat()]);
      const roleId = nodeOf(graph, "view").id;

      expect(idsOf(graph, roleId, { maxNodes: 5 })).toHaveLength(5);
      expect(idsOf(graph, roleId, { maxNodes: 5 })).toContain(roleId);
      expect(idsOf(graph, roleId, { maxNodes: 1 })).toEqual([roleId]);
    });

    it("shows a pod on its own next to the collapsed ones of the same workload", () => {
      const graph = build(app("web"));
      const pod = [...graph.nodes.values()].find(({ kind }) => kind === "Pod") as GraphNode;

      expect(idsOf(graph, pod.id)).toEqual(expect.arrayContaining([pod.id, "pods:apps/Deployment/shop/web"]));
      expect(selectView(graph, { ...options, focusedId: pod.id }).total).toBe(5);
    });

    it("shows it although its kind is hidden, and the others of the kind stay hidden", () => {
      const graph = build([...app("web"), ...app("api")]);
      const web = id("Deployment", "apps/v1", "web");
      const ids = idsOf(graph, web, { hiddenKinds: new Set(["apps/ReplicaSet", "apps/Deployment"]) });

      expect(ids).toContain(web);
      expect(ids).toContain(`pods:${web}`);
      expect(ids).not.toContain(id("Deployment", "apps/v1", "api"));
    });
  });

  it("names the objects with problems that it leaves out", () => {
    const graph = build([...app("a", { pods: 3 }), ...app("b", { pods: 3 })]);
    const broken = new Map(
      [...graph.nodes].map(([id, node]) => [id, node.kind === "Pod" ? { ...node, health: "error" as const } : node]),
    );
    const view = (maxNodes: number) =>
      selectView({ ...graph, nodes: broken }, { ...options, maxNodes, expanded: new Set(["namespace:shop"]) });
    const whole = view(300);
    const half = view(whole.nodes.length / 2);

    expect(whole.omittedProblems).toEqual([]);
    expect(half.nodes).toHaveLength(whole.nodes.length / 2);
    // The pods that one node stands for count each.
    expect(half.omittedProblems).toHaveLength(3);
    expect(half.omittedProblems.every((id) => broken.get(id)?.kind === "Pod")).toBe(true);
  });

  it("shows the volume of a claim, its class and the workloads that use it, and no other workload", () => {
    const claim = (name: string, volumeName?: string) =>
      object("PersistentVolumeClaim", "v1", name, { spec: { storageClassName: "fast", volumeName } });
    const database = object("StatefulSet", "apps/v1", "db", { spec: { template: { spec: {} } } });
    const pod = object("Pod", "v1", "db-0", {
      owner: database,
      spec: { volumes: [{ persistentVolumeClaim: { claimName: "data-db-0" } }] },
      status: running,
    });
    const graph = build([
      ...app("web"),
      database,
      pod,
      claim("data-db-0", "pv-1"),
      claim("waiting"),
      object("PersistentVolume", "v1", "pv-1", { namespace: null, spec: { storageClassName: "fast" } }),
      object("PersistentVolume", "v1", "pv-of-others", { namespace: null, spec: { storageClassName: "fast" } }),
      object("StorageClass", "storage.k8s.io/v1", "fast", { namespace: null }),
    ]);
    const part = reachFrom(graph, [{ kind: "PersistentVolumeClaim", apiVersion: "v1" }]);

    expect(edgesOf(part.edges)).toEqual([
      "/PersistentVolume//pv-1 is of storage.k8s.io/StorageClass//fast",
      "/PersistentVolumeClaim/shop/data-db-0 is bound to /PersistentVolume//pv-1",
      "/PersistentVolumeClaim/shop/waiting is of storage.k8s.io/StorageClass//fast",
      "/Pod/shop/db-0 uses /PersistentVolumeClaim/shop/data-db-0",
      "apps/StatefulSet/shop/db owns /Pod/shop/db-0",
    ]);
    expect(part.nodes.size).toBe(6);
  });

  it("shows what uses an account, and what its bindings and those of users grant, and not the rest of the cluster", () => {
    const rbac = "rbac.authorization.k8s.io/v1";
    const binding = (kind: string, name: string, namespace: string, roleRef: any, subjects: any[]) =>
      Object.assign(object(kind, rbac, name, { namespace }), { roleRef, subjects });
    const account = { kind: "ServiceAccount", name: "web", namespace: "shop" };
    const template = (serviceAccountName?: string) => ({ spec: { template: { spec: { serviceAccountName } } } });
    const graph = build(
      [
        object("ServiceAccount", "v1", "web"),
        object("ServiceAccount", "v1", "default"),
        object("Deployment", "apps/v1", "web", template("web")),
        object("Deployment", "apps/v1", "plain", template()),
        object("Role", rbac, "reader"),
        object("ClusterRole", rbac, "view", { namespace: "" }),
        object("ClusterRole", rbac, "unrelated", { namespace: "" }),
        binding("RoleBinding", "web", "shop", { kind: "Role", name: "reader" }, [account]),
        binding("RoleBinding", "people", "shop", { kind: "ClusterRole", name: "view" }, [
          { kind: "User", name: "ann" },
        ]),
        binding("ClusterRoleBinding", "web", "", { kind: "ClusterRole", name: "view" }, [account]),
        binding("ClusterRoleBinding", "other", "", { kind: "ClusterRole", name: "view" }, [
          { kind: "Group", name: "admins" },
        ]),
      ],
      { referenceKinds: new Set(["rbac.authorization.k8s.io/User", "rbac.authorization.k8s.io/Group"]) },
    );
    const reached = reachFrom(graph, [
      { kind: "ServiceAccount", apiVersion: "v1" },
      { kind: "RoleBinding", apiVersion: rbac },
      { kind: "Role", apiVersion: rbac },
    ]);
    const shortOf = (nodeName: string) => nodeName.replace("rbac.authorization.k8s.io/", "");

    expect(reached.edges.map(({ source, target }) => `${shortOf(source)} > ${shortOf(target)}`).sort()).toEqual([
      "/ServiceAccount/shop/web > ClusterRoleBinding//web",
      "/ServiceAccount/shop/web > RoleBinding/shop/web",
      "ClusterRoleBinding//web > ClusterRole//view",
      "RoleBinding/shop/people > ClusterRole//view",
      "RoleBinding/shop/web > Role/shop/reader",
      "User//ann > RoleBinding/shop/people",
      "apps/Deployment/shop/plain > /ServiceAccount/shop/default",
      "apps/Deployment/shop/web > /ServiceAccount/shop/web",
    ]);
    expect([...reached.nodes.keys()].filter((name) => /unrelated|other|admins/.test(name))).toEqual([]);
  });

  it("puts what the namespaces share in a frame above theirs, and what serves only one of them in its frame", () => {
    const claim = (name: string, namespace: string) =>
      object("PersistentVolumeClaim", "v1", name, { namespace, spec: { volumeName: `pv-${name}` } });
    const volume = (name: string, storageClassName: string) =>
      object("PersistentVolume", "v1", `pv-${name}`, { namespace: null, spec: { storageClassName } });
    const storageClass = (name: string) => object("StorageClass", "storage.k8s.io/v1", name, { namespace: null });
    const graph = build([
      claim("a", "alpha"),
      claim("b", "beta"),
      claim("c", "beta"),
      volume("a", "shared"),
      volume("b", "shared"),
      volume("c", "own"),
      storageClass("shared"),
      storageClass("own"),
    ]);
    const view = selectView(graph, options);
    const { groups, positions } = layoutView(view);
    const frameOf = (kind: string, name: string) => {
      const { y } = positions.get(view.nodes.find((node) => node.kind === kind && node.label === name)!.id)!;

      return groups.find((group) => y > group.y && y < group.y + group.height)?.title;
    };

    expect(groups.map(({ title }) => title)).toEqual(["Cluster", "alpha", "beta"]);
    expect(["a", "b", "c"].map((name) => frameOf("PersistentVolume", `pv-${name}`))).toEqual(["alpha", "beta", "beta"]);
    expect(["shared", "own"].map((name) => frameOf("StorageClass", name))).toEqual(["Cluster", "beta"]);
    expect(layoutView(view, { groupBy: "none" }).groups).toEqual([]);

    const collapsed = selectView(graph, { ...options, maxNodes: 4 });

    // The volumes would otherwise be left without their claims.
    expect(collapsed.nodes.map(({ label, status }) => [label, status])).toEqual([
      ["shared", undefined],
      ["alpha", "2 objects"],
      ["beta", "5 objects"],
    ]);
    expect(layoutView(collapsed).groups.map(({ title }) => title)).toEqual(["Cluster"]);
  });

  it("puts the frames below each other when lines go between them, however wide the collapsed namespaces are", () => {
    const names = Array.from({ length: 40 }, (_, index) => `ns-${10 + index}`);
    const view = selectView(
      build([
        ...names.flatMap((namespace) =>
          ["a", "b"].map((name) =>
            object("PersistentVolumeClaim", "v1", name, { namespace, spec: { storageClassName: "fast" } }),
          ),
        ),
        object("StorageClass", "storage.k8s.io/v1", "fast", { namespace: null }),
      ]),
      { ...options, maxNodes: 60, expanded: new Set(["namespace:ns-10", "namespace:ns-11"]) },
    );
    const { groups, width } = layoutView(view, { maxWidth: 3000 });

    expect(groups.map(({ title, x }) => [title, x])).toEqual([
      ["Cluster", 0],
      ["ns-10", 0],
      ["ns-11", 0],
    ]);
    expect(width).toBeGreaterThan(2 * groups[0].width);
  });

  it("shows the workloads behind a Service, and none without one", () => {
    const [deployment, replicaSet, ...rest] = app("web", { pods: 1 });
    const batch = app("batch", { pods: 1 }).filter((item) => item.kind !== "Service");
    const part = reachFrom(build([deployment, replicaSet, ...rest, ...batch]), [{ kind: "Service", apiVersion: "v1" }]);

    expect([...part.nodes.values()].map((node) => `${node.kind} ${node.name}`).sort()).toEqual([
      "Deployment web",
      "Pod web-abc-0",
      "ReplicaSet web-abc",
      "Service web",
    ]);
  });

  it("does not reach other workloads over a Secret they share", () => {
    const shared = { spec: { template: { spec: { volumes: [{ secret: { secretName: "shared" } }] } } } };
    const graph = build(
      [object("Deployment", "apps/v1", "one", shared), object("Deployment", "apps/v1", "two", shared)],
      { referenceKinds: new Set(["/Secret"]) },
    );

    expect(reachAround(graph, [id("Deployment", "apps/v1", "one")]).nodes.size).toBe(2);
  });

  it("goes from a workload to its Service, its config and its storage, and not on to others that share them", () => {
    const pvc = (name: string) =>
      object("PersistentVolumeClaim", "v1", name, { spec: { volumeName: `pv-${name}`, storageClassName: "fast" } });
    const pv = (name: string) =>
      object("PersistentVolume", "v1", `pv-${name}`, { namespace: "", spec: { storageClassName: "fast" } });
    const database = (name: string) => {
      const labels = { app: name };
      const owner = object("StatefulSet", "apps/v1", name, { labels, spec: { replicas: 1 } });
      const spec = {
        containers: [{ envFrom: [{ configMapRef: { name: "settings" } }] }],
        volumes: [{ persistentVolumeClaim: { claimName: `data-${name}` } }],
      };

      owner.spec = { replicas: 1, template: { spec: { containers: spec.containers } } };

      return [
        owner,
        object("Pod", "v1", `${name}-0`, { owner, labels, spec, status: running }),
        object("Service", "v1", name, { spec: { selector: labels } }),
        pvc(`data-${name}`),
        pv(`data-${name}`),
      ];
    };
    const graph = build(
      [
        ...database("one"),
        ...database("two"),
        object("StorageClass", "storage.k8s.io/v1", "fast", { namespace: "" }),
        object("Ingress", "networking.k8s.io/v1", "one", {
          spec: { rules: [{ http: { paths: [{ backend: { service: { name: "one" } } }] } }] },
        }),
      ],
      { referenceKinds: new Set(["/ConfigMap"]) },
    );
    const around = (kind: string, apiVersion: string, name: string) =>
      [...reachAround(graph, [id(kind, apiVersion, name)]).nodes.values()]
        .map((node) => `${node.kind} ${node.name}`)
        .sort();
    const storage = [
      "PersistentVolume pv-data-one",
      "PersistentVolumeClaim data-one",
      "Pod one-0",
      "Service one",
      "StatefulSet one",
      "StorageClass fast",
    ];

    expect(around("StatefulSet", "apps/v1", "one")).toEqual(["ConfigMap settings", "Ingress one", ...storage]);
    expect(around("PersistentVolumeClaim", "v1", "data-one")).toEqual(["Ingress one", ...storage]);
  });

  it("shows what a built-in object is, such as its version, its schedule or its size", () => {
    const workload = (name: string, image: string) =>
      object("Deployment", "apps/v1", name, { spec: { template: { spec: { containers: [{ image }] } } } });
    const { nodes } = build([
      workload("tag", "registry:5000/shop/web:v1.2.3"),
      workload("both", "web:v2@sha256:0123456789"),
      workload("digest", "registry:5000/web@sha256:0123456789"),
      workload("none", "registry:5000/web"),
      object("Service", "v1", "web", { spec: { ports: [{ port: 80 }, { port: 443 }] } }),
      object("Service", "v1", "headless", { spec: {} }),
      object("CronJob", "batch/v1", "nightly", { spec: { schedule: "0 3 * * *" } }),
      object("PersistentVolumeClaim", "v1", "data", {
        spec: { resources: { requests: { storage: "1Gi" } } },
        status: { phase: "Bound", capacity: { storage: "2Gi" } },
      }),
    ]);

    expect(Object.fromEntries([...nodes.values()].map((node) => [node.name, node.detail]))).toEqual({
      tag: "v1.2.3",
      both: "v2",
      digest: "0123456",
      none: undefined,
      web: ":80 +1",
      headless: undefined,
      nightly: "0 3 * * *",
      data: "2Gi",
    });
  });

  it("places a kind of several lanes by what its objects are connected with", () => {
    const using = (name: string) => ({ spec: { containers: [{ envFrom: [{ configMapRef: { name } }] }] } });
    const job = object("CronJob", "batch/v1", "nightly", {
      spec: { jobTemplate: { spec: { template: using("early") } } },
    });
    const web = object("Deployment", "apps/v1", "web", { spec: { template: using("late") } });
    const view = selectView(build([job, web], { referenceKinds: new Set(["/ConfigMap"]) }), options);
    const config = { kind: "ConfigMap", apiVersion: "v1" };
    const { positions, groups } = layoutView(view, {
      lanes: [
        { kinds: [{ kind: "CronJob", apiVersion: "batch/v1" }] },
        { title: "Jobs use", kinds: [config] },
        { kinds: [{ kind: "Deployment", apiVersion: "apps/v1" }] },
        { title: "Workloads use", kinds: [config] },
      ],
    });
    const x = (node: string) => positions.get(node)?.x as number;

    expect(groups[0].lanes.map(({ title }) => title)).toEqual(["CronJob", "Jobs use", "Deployment", "Workloads use"]);
    expect(x(id("ConfigMap", "v1", "early"))).toBeLessThan(x(id("Deployment", "apps/v1", "web")));
    expect(x(id("ConfigMap", "v1", "late"))).toBeGreaterThan(x(id("Deployment", "apps/v1", "web")));
  });
});
