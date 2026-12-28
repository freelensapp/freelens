/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { buildGraph, nodeId } from "./build-graph";
import { sharedLabels } from "./grouping";
import { kindKeyOf } from "./kind-key";
import { contentOf } from "./kinds";
import { addToLanes, defaultLanes } from "./lanes";
import { beadClearance, layoutView, nodeSizes } from "./layout";
import { reach, reachFrom } from "./reach";
import { withRegisteredKinds } from "./registration";
import { selectView } from "./select-view";

import type { ResourceMapGroupBy } from "./grouping";
import type { GraphInput } from "./types";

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
    relations: [],
    isListed: (kindKey) => listed.has(kindKey),
    ...input,
  });
};

const options = {
  hiddenKinds: new Set(["apps/ReplicaSet"]),
  collapsePods: true,
  expanded: new Set<string>(),
  maxNodes: 300,
};
const id = (kind: string, apiVersion: string, name: string, namespace = "shop") =>
  nodeId({ kind, apiVersion, name, namespace });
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

  it("shows the health of the worst pod on the collapsed pods", () => {
    const waiting = { phase: "Running", containerStatuses: [{ state: { waiting: { reason: "CrashLoopBackOff" } } }] };
    const view = selectView(build(app("web", { podStatus: waiting })), options);

    expect(view.nodes.find((node) => node.type === "pods")).toMatchObject({ health: "error", status: "0/3 ready" });
  });

  it("draws a Secret from the references alone, once for the workload and not for each pod", () => {
    const graph = build(app("web"), { referenceKinds: new Set(["/Secret"]) });

    expect(graph.nodes.get(id("Secret", "v1", "web-secret"))).toMatchObject({ placeholder: "reference" });
    expect(edgesOf(graph.edges).filter((edge) => edge.includes("uses"))).toEqual([
      "apps/Deployment/shop/web uses /Secret/shop/web-secret",
    ]);
  });

  it("tells a listed object that does not exist from one that could not be read", () => {
    const refs = [
      { kind: "Deployment", apiVersion: "apps/v1", name: "gone", namespace: "shop" },
      { kind: "Service", apiVersion: "v1", name: "denied", namespace: "shop" },
    ];
    const graph = build([], { refs, isListed: (kind) => kind === "apps/Deployment" });

    expect([...graph.nodes.values()].map(({ name, placeholder }) => [name, placeholder])).toEqual([
      ["gone", "missing"],
      ["denied", "unreadable"],
    ]);
  });

  it("follows a relation given for a custom resource, across namespaces", () => {
    const kustomization = object("Kustomization", "kustomize.toolkit.fluxcd.io/v1", "apps", { namespace: "flux" });
    const ref = { kind: "Deployment", apiVersion: "apps/v1", name: "web", namespace: "shop" };
    const graph = build([kustomization, ...app("web"), ...app("other")], {
      relations: [
        {
          kind: "Kustomization",
          apiVersion: "kustomize.toolkit.fluxcd.io/v1",
          relate: () => [{ ref, label: "manages" }],
        },
      ],
    });

    expect(edgesOf(graph.edges)).toContain(
      "kustomize.toolkit.fluxcd.io/Kustomization/flux/apps manages apps/Deployment/shop/web",
    );

    const owned = reach(graph, [ref], "owned");

    expect([...owned.nodes.values()].map((node) => node.kind)).toEqual([
      "Deployment",
      "ReplicaSet",
      "Pod",
      "Pod",
      "Pod",
    ]);
    expect(reach(graph, [ref], "related").nodes.size).toBe(7);
  });

  it("does not reach other workloads over a Secret they share", () => {
    const shared = { spec: { template: { spec: { volumes: [{ secret: { secretName: "shared" } }] } } } };
    const graph = build(
      [object("Deployment", "apps/v1", "one", shared), object("Deployment", "apps/v1", "two", shared)],
      { referenceKinds: new Set(["/Secret"]) },
    );

    expect([
      ...reach(graph, [{ kind: "Deployment", apiVersion: "apps/v1", name: "one", namespace: "shop" }], "related").nodes,
    ]).toHaveLength(2);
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
      [...reach(graph, [{ kind, apiVersion, name, namespace: "shop" }], "related").nodes.values()]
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

  it("groups the beads by the lanes of their kinds, or by a label they share", () => {
    const view = selectView(several, options);
    const groupsBy = (groupBy: ResourceMapGroupBy) =>
      layoutView(view, { style: "beads", groupBy }).groups.map((group) => group.title);

    expect(sharedLabels(several)).toEqual(["app"]);
    expect(groupsBy("namespace")).toEqual(["other", "shop"]);
    expect(groupsBy("kind")).toEqual(["Service", "Deployment", "Pod"]);
    expect(groupsBy("label:app")).toEqual(["api", "web"]);
  });

  it("follows the given lanes, and gives a kind in none of them a column by its relations", () => {
    const view = selectView(
      build([...app("web"), object("Example", "example.io/v1", "one")], {
        relations: [
          {
            kind: "Example",
            apiVersion: "example.io/v1",
            relate: () => [{ ref: { kind: "Deployment", apiVersion: "apps/v1", name: "web", namespace: "shop" } }],
          },
        ],
      }),
      { ...options, hiddenKinds: new Set(["apps/ReplicaSet"]) },
    );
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

  it.each(["cards", "beads"] as const)("places no two %s over each other, and the same nodes always alike", (style) => {
    const view = selectView(several, { ...options, collapsePods: style === "cards" });
    const { positions } = layoutView(view, { style });
    const placed = [...positions.values()];
    // The names of two beads may touch, the beads may not.
    const { width, height } = style === "cards" ? nodeSizes.cards : { width: 32, height: 32 };

    placed.forEach((a, index) => {
      for (const b of placed.slice(index + 1)) {
        expect(Math.abs(a.x - b.x) >= width || Math.abs(a.y - b.y) >= height).toBe(true);
      }
    });
    expect(layoutView(view, { style }).positions).toEqual(positions);
  });

  it("draws no line between two beads through a third one, in whatever namespaces they are", () => {
    // As an operator that installed all the others, some of which name each other.
    const operator = object("Operator", "example.com/v1", "operator", { namespace: "system" });
    const installed = Array.from({ length: 34 }, (_, index) =>
      object("Part", "example.com/v1", `part-${index}`, { namespace: index % 3 ? "system" : "apps", owner: operator }),
    );
    const refOf = ({ kind, apiVersion, metadata }: KubeObject) => ({
      kind,
      apiVersion,
      name: metadata.name,
      namespace: metadata.namespace,
    });
    const graph = build([operator, ...installed], {
      relations: [
        {
          kind: "Part",
          apiVersion: "example.com/v1",
          relate: (part) => {
            const index = installed.indexOf(part);

            return index % 8 === 0 ? [{ ref: refOf(installed[index + 1]), label: "uses" }] : [];
          },
        },
      ],
    });
    const view = selectView(graph, options);
    const { positions, groups } = layoutView(view, { style: "beads", groupBy: "none" });
    const crossed = view.edges.flatMap(({ source, target }) => {
      const [from, to] = [positions.get(source)!, positions.get(target)!];
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      const length = Math.hypot(dx, dy);

      return [...positions].filter(([other, { x, y }]) => {
        const along = ((x - from.x) * dx + (y - from.y) * dy) / length;
        const aside = Math.abs(dx * (y - from.y) - dy * (x - from.x)) / length;

        return other !== source && other !== target && along > 0 && along < length && aside < 16;
      });
    });

    expect(beadClearance).toBeGreaterThan(16);
    expect(view.edges.length).toBe(39);
    expect(groups).toEqual([]);
    expect(crossed).toEqual([]);
  });

  it("shows every pod where the pods are not collapsed, unless there are too many", () => {
    const pods = (maxNodes: number) =>
      selectView(several, { ...options, collapsePods: false, maxNodes }).nodes.filter((node) => node.kind === "Pod");

    expect(pods(300)).toHaveLength(9);
    expect(pods(10)).toHaveLength(3);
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

    console.log(`${objects.length} objects in ${elapsed.toFixed(0)} ms`);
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

  it("puts what is in no namespace in the frame of the only one it serves, and what several share below them", () => {
    const at = (kind: string, name: string, namespace = "") => object(kind, "example.com/v1", name, { namespace });
    const names = (kind: string, targets: Record<string, [string, string]>) => ({
      kind,
      apiVersion: "example.com/v1",
      relate: (from: KubeObject) => {
        const target = targets[from.getName()];

        return target ? [{ ref: { kind: target[0], apiVersion: "example.com/v1", name: target[1] } }] : [];
      },
    });
    const graph = build(
      [
        at("Account", "a", "one"),
        at("Account", "b", "two"),
        ...["a", "b", "a-shared", "b-shared"].map((name) => at("Binding", name)),
        ...["a", "b", "shared"].map((name) => at("Role", name)),
      ],
      {
        relations: [
          names("Account", { a: ["Binding", "a"], b: ["Binding", "b"] }),
          names("Account", { a: ["Binding", "a-shared"], b: ["Binding", "b-shared"] }),
          names("Binding", {
            a: ["Role", "a"],
            b: ["Role", "b"],
            "a-shared": ["Role", "shared"],
            "b-shared": ["Role", "shared"],
          }),
        ],
      },
    );
    const { groups, positions } = layoutView(selectView(graph, options));
    const frameOf = (kind: string, name: string) => {
      const { y } = positions.get(id(kind, "example.com/v1", name, ""))!;

      return groups.find((group) => y > group.y && y < group.y + group.height)?.title;
    };

    expect(["a", "a-shared", "b", "b-shared"].map((name) => frameOf("Binding", name))).toEqual([
      "one",
      "one",
      "two",
      "two",
    ]);
    expect(["a", "b", "shared"].map((name) => frameOf("Role", name))).toEqual(["one", "two", undefined]);
    expect(positions.get(id("Role", "example.com/v1", "shared", ""))!.y).toBeGreaterThan(groups[1].y);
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

  it("places what an extension adds next to the kinds it names, whatever the order it lists them in", () => {
    const gateway = { kind: "Gateway", apiVersion: "gateway.networking.k8s.io/v1" };
    const http = { kind: "HTTPRoute", apiVersion: "gateway.networking.k8s.io/v1" };
    const grpc = { kind: "GRPCRoute", apiVersion: "gateway.networking.k8s.io/v1" };
    const listeners = { kind: "ListenerSet", apiVersion: "gateway.networking.k8s.io/v1" };
    const lost = { kind: "Lost", apiVersion: "example.com/v1" };
    const service = { kind: "Service", apiVersion: "v1" };
    const lanes = addToLanes(defaultLanes, [
      { ...listeners, lane: { before: http } },
      { ...gateway, lane: { with: { kind: "Ingress", apiVersion: "networking.k8s.io/v1" } } },
      { ...http, lane: { before: service } },
      { ...grpc, lane: { before: service } },
      { ...lost, lane: { after: { kind: "Unknown", apiVersion: "example.com/v1" } } },
      { ...service, lane: { after: gateway } },
    ]);

    expect(lanes.slice(0, 4).map(({ kinds }) => kinds.map(({ kind }) => kind))).toEqual([
      ["Ingress", "Gateway"],
      ["ListenerSet"],
      ["HTTPRoute", "GRPCRoute"],
      ["Service"],
    ]);
    expect(lanes).toHaveLength(defaultLanes.length + 2);
  });

  it("draws an arrow from what an object names, reads a status, and tells kinds of two groups apart", () => {
    const apiVersion = "gateway.networking.k8s.io/v1";
    const graph = build(
      [
        ...app("web", { pods: 1 }),
        object("Service", "serving.knative.dev/v1", "web", { spec: { selector: { app: "web" } } }),
        object("Gateway", apiVersion, "public"),
        object("HTTPRoute", apiVersion, "shop"),
      ],
      {
        relations: [
          {
            kind: "HTTPRoute",
            apiVersion,
            relate: () => [
              { ref: { kind: "Gateway", apiVersion, name: "public", namespace: "shop" }, direction: "from" },
              { ref: { kind: "Service", apiVersion: "v1", name: "web", namespace: "shop" }, label: "routes to" },
            ],
          },
        ],
        statuses: [{ kind: "Gateway", apiVersion, statusOf: () => ({ health: "error", status: "Not programmed" }) }],
      },
    );

    expect(edgesOf(graph.edges).filter((edge) => !edge.includes(" owns "))).toEqual([
      "/Service/shop/web selects /Pod/shop/web-abc-0",
      "gateway.networking.k8s.io/Gateway/shop/public relates to gateway.networking.k8s.io/HTTPRoute/shop/shop",
      "gateway.networking.k8s.io/HTTPRoute/shop/shop routes to /Service/shop/web",
    ]);
    expect(graph.nodes.get(id("Gateway", apiVersion, "public"))).toMatchObject({
      health: "error",
      status: "Not programmed",
    });
  });

  it("shows what a built-in object is, and the short status only of one with a problem", () => {
    const workload = (name: string, image: string, readyReplicas: number) =>
      object("Deployment", "apps/v1", name, {
        spec: { replicas: 3, template: { spec: { containers: [{ image }] } } },
        status: { readyReplicas },
      });
    const { nodes } = build([
      workload("tag", "registry:5000/shop/web:v1.2.3", 3),
      workload("both", "web:v2@sha256:0123456789", 1),
      workload("digest", "registry:5000/web@sha256:0123456789", 0),
      workload("none", "registry:5000/web", 3),
      object("Service", "v1", "web", { spec: { ports: [{ port: 80 }, { port: 443 }] } }),
      object("Service", "v1", "headless", { spec: {} }),
      object("CronJob", "batch/v1", "nightly", { spec: { schedule: "0 3 * * *" } }),
      object("PersistentVolumeClaim", "v1", "data", {
        spec: { resources: { requests: { storage: "1Gi" } } },
        status: { phase: "Bound", capacity: { storage: "2Gi" } },
      }),
    ]);

    expect(Object.fromEntries([...nodes.values()].map((node) => [node.name, [node.detail, node.shortStatus]]))).toEqual(
      {
        tag: ["v1.2.3", undefined],
        both: ["v2", "1/3"],
        digest: ["0123456", "0/3"],
        none: [undefined, undefined],
        web: [":80 +1", undefined],
        headless: [undefined, undefined],
        nightly: ["0 3 * * *", undefined],
        data: ["2Gi", undefined],
      },
    );
  });

  it("takes the short status and the detail from an extension, also for a kind of the host", () => {
    const errors: string[] = [];
    const deployment = { kind: "Deployment", apiVersion: "apps/v1" };
    const added = [
      {
        ...deployment,
        shortStatusOf: (object: KubeObject) => (object.getName() === "canary" ? "20%" : undefined),
        detailOf: (object: any) => object.spec.release.name,
      },
      { kind: "Example", apiVersion: "example.com/v1", shortStatusOf: () => 7 as any, detailOf: () => "blue" },
    ];
    const { shortStatuses, details } = contentOf(withRegisteredKinds([deployment], added), {
      onError: (reader) => errors.push(reader),
    });
    const release = (name: string, spec: object = {}) =>
      object("Deployment", "apps/v1", name, {
        spec: { replicas: 2, template: { spec: { containers: [{ image: "web:v1" }] } }, ...spec },
      });
    const { nodes } = build(
      [
        release("canary", { release: { name: "summer" } }),
        release("plain"),
        object("Example", "example.com/v1", "example"),
      ],
      { shortStatuses, details },
    );

    expect([...nodes.values()].map(({ shortStatus, detail }) => [shortStatus, detail])).toEqual([
      ["20%", "summer"],
      ["0/2", "v1"],
      [undefined, "blue"],
    ]);
    expect(errors).toEqual(['"detailOf" of Deployment']);
  });

  it("keeps the map when an object cannot be read, and says so", () => {
    const example = { kind: "Example", apiVersion: "example.io/v1" };
    const failed: string[] = [];
    const fail = () => {
      throw new Error("no spec");
    };
    const { relations, statuses } = contentOf([{ ...example, relate: fail, statusOf: fail }], {
      onError: (reader) => failed.push(reader),
    });
    const graph = build([object("Example", example.apiVersion, "one")], { relations, statuses });

    expect([...graph.nodes.values()]).toMatchObject([{ name: "one", health: "unknown" }]);
    expect(failed.sort()).toEqual(['"relate" of Example', '"statusOf" of Example']);
  });

  it("lets extensions tell more about a kind of the host without changing how it is shown", () => {
    const service = { kind: "Service", apiVersion: "v1" };
    const pod = { kind: "Pod", apiVersion: "v1", onlyConnected: true };
    const example = { kind: "Example", apiVersion: "example.io/v1" };
    const { mainKinds, connectedKinds, relations } = contentOf(
      withRegisteredKinds(
        [service, pod],
        [
          { kind: "Pod", apiVersion: "v1", relate: () => [] },
          { ...service, onlyConnected: true },
          { ...example, onlyConnected: true },
          example,
        ],
      ),
      { onError: () => {} },
    );
    const names = (kinds: readonly { kind: string }[]) => kinds.map(({ kind }) => kind);

    expect(names(mainKinds)).toEqual(["Service", "Service", "Example"]);
    expect(names(connectedKinds)).toEqual(["Pod", "Pod", "Example"]);
    expect(names(relations)).toEqual(["Pod"]);
  });

  it("takes the short names of the kinds from extensions, but not for a kind of the host", () => {
    const gateway = { kind: "Gateway", apiVersion: "gateway.networking.k8s.io/v1" };
    const { shortNames } = contentOf(
      withRegisteredKinds(
        [{ kind: "Service", apiVersion: "v1" }],
        [
          { kind: "Service", apiVersion: "v1", shortName: "X" },
          { ...gateway, shortName: "GW" },
          { ...gateway, shortName: "GATE" },
          { kind: "Service", apiVersion: "serving.knative.dev/v1", shortName: "KSVC" },
        ],
      ),
      { onError: () => {} },
    );

    expect([...shortNames].sort()).toEqual([
      ["gateway.networking.k8s.io/Gateway", "GW"],
      ["serving.knative.dev/Service", "KSVC"],
    ]);
  });

  it("draws a ConfigMap that a relation names, with a link to its details, when its kind is on the map", () => {
    const relations = [
      {
        kind: "Example",
        apiVersion: "example.io/v1",
        relate: () => [{ ref: { kind: "ConfigMap", apiVersion: "v1", name: "values", namespace: "shop" } }],
      },
    ];
    const objects = [object("Example", "example.io/v1", "one")];
    const graph = build(objects, {
      relations,
      referenceKinds: new Set(["/ConfigMap"]),
      linkOf: ({ kind, name }) => `/${kind}/${name}`,
    });

    expect(graph.nodes.get(id("ConfigMap", "v1", "values"))).toMatchObject({
      placeholder: "reference",
      selfLink: "/ConfigMap/values",
    });
    expect(graph.edges).toHaveLength(1);
    expect(build(objects, { relations, isListed: () => false }).nodes.size).toBe(1);
  });

  it("places a kind of several lanes by what its objects are connected with", () => {
    const release = { kind: "HelmRelease", apiVersion: "helm.toolkit.fluxcd.io/v2" };
    const config = { kind: "ConfigMap", apiVersion: "v1" };
    const configMap = (name: string) => ({ ...config, name, namespace: "shop" });
    const deployment = { kind: "Deployment", apiVersion: "apps/v1" };
    const view = selectView(
      build([object(release.kind, release.apiVersion, "web"), object("Deployment", "apps/v1", "web")], {
        referenceKinds: new Set(["/ConfigMap"]),
        relations: [
          { ...release, relate: () => [{ ref: configMap("values"), direction: "from" }, { ref: configMap("both") }] },
          { ...deployment, relate: () => [{ ref: configMap("used") }, { ref: configMap("both") }] },
        ],
      }),
      { ...options },
    );
    const lanes = [
      { kinds: [config] },
      { kinds: [release] },
      { kinds: [deployment] },
      { title: "Config", kinds: [config] },
    ];
    const { positions, groups } = layoutView(view, { lanes });
    const x = (name: string) => positions.get(id("ConfigMap", "v1", name))?.x as number;

    expect(groups[0].lanes.map(({ title }) => title)).toEqual(["ConfigMap", "HelmRelease", "Deployment", "Config"]);
    expect(x("values")).toBeLessThan(positions.get(id(release.kind, release.apiVersion, "web"))?.x as number);
    expect(x("used")).toBeGreaterThan(positions.get(id("Deployment", "apps/v1", "web"))?.x as number);
    expect(x("both")).toBe(x("used"));
  });
});
