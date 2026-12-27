/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { healthOf } from "./health";
import { groupOf, kindKeyOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

import type { Gap, GraphEdge, GraphInput, GraphNode, ResourceGraph, ResourceMapObjectRef } from "./types";

/** The id of a node: the version is not part of it, as one object is served in every version of its kind. */
export const nodeId = ({ apiVersion, kind, name, namespace }: ResourceMapObjectRef) =>
  `${groupOf(apiVersion)}/${kind}/${namespace ?? ""}/${name}`;

const refOf = (object: KubeObject): ResourceMapObjectRef => ({
  apiVersion: object.apiVersion,
  kind: object.kind,
  name: object.getName(),
  namespace: object.getNs(),
});

interface PodSpec {
  readonly serviceAccountName?: string;
  readonly volumes?: readonly {
    readonly configMap?: { readonly name?: string };
    readonly secret?: { readonly secretName?: string };
    readonly persistentVolumeClaim?: { readonly claimName?: string };
    readonly projected?: {
      readonly sources?: readonly {
        readonly configMap?: { readonly name?: string };
        readonly secret?: { readonly name?: string };
      }[];
    };
  }[];
  readonly containers?: readonly Container[];
  readonly initContainers?: readonly Container[];
}

interface Container {
  readonly env?: readonly {
    readonly valueFrom?: {
      readonly configMapKeyRef?: { readonly name?: string };
      readonly secretKeyRef?: { readonly name?: string };
    };
  }[];
  readonly envFrom?: readonly {
    readonly configMapRef?: { readonly name?: string };
    readonly secretRef?: { readonly name?: string };
  }[];
}

const rbacGroup = "rbac.authorization.k8s.io";

interface RoleBindingFields {
  readonly subjects?: readonly { readonly kind: string; readonly name: string; readonly namespace?: string }[];
  readonly roleRef?: { readonly kind: string; readonly name: string };
}

const podSpecOf = (object: KubeObject): PodSpec | undefined => {
  const spec = object.spec as
    | { template?: { spec?: PodSpec }; jobTemplate?: { spec?: { template?: { spec?: PodSpec } } } }
    | undefined;

  switch (object.kind) {
    case "Pod":
      return object.spec as PodSpec | undefined;
    case "CronJob":
      return spec?.jobTemplate?.spec?.template?.spec;
    default:
      return spec?.template?.spec;
  }
};

type Labels = Readonly<Partial<Record<string, string>>>;

/** Objects by their namespace and each of their labels. */
class LabelIndex {
  private readonly byLabel = new Map<string, { object: KubeObject; labels: Labels }[]>();

  add(object: KubeObject, labels: Labels = {}) {
    for (const [key, value] of Object.entries(labels)) {
      const label = `${object.getNs()}/${key}=${value}`;
      const entries = this.byLabel.get(label);

      if (entries) entries.push({ object, labels });
      else this.byLabel.set(label, [{ object, labels }]);
    }
  }

  select(namespace: string | undefined, selector: Labels): KubeObject[] {
    const entries = Object.entries(selector);

    if (entries.length === 0) return [];

    // The rarest label leaves the fewest objects to compare.
    const [candidates] = entries
      .map(([key, value]) => this.byLabel.get(`${namespace}/${key}=${value}`) ?? [])
      .sort((a, b) => a.length - b.length);

    return candidates
      .filter(({ labels }) => entries.every(([key, value]) => labels[key] === value))
      .map(({ object }) => object);
  }
}

const serviceWorkloads = new Set(["apps/Deployment", "apps/StatefulSet", "apps/DaemonSet"]);

type Side = "before" | "after";

const sides = ["before", "after"] as const;

/** The ConfigMaps, the Secrets and the claims that a pod spec names, each once. */
const referencesOf = (spec: PodSpec): Map<string, { kind: string; name: string }> => {
  const found = new Map<string, { kind: string; name: string }>();
  const add = (kind: string, name: string | undefined) => {
    if (name) found.set(`${kind}/${name}`, { kind, name });
  };

  for (const volume of spec.volumes ?? []) {
    add("ConfigMap", volume.configMap?.name);
    add("Secret", volume.secret?.secretName);
    add("PersistentVolumeClaim", volume.persistentVolumeClaim?.claimName);

    for (const source of volume.projected?.sources ?? []) {
      add("ConfigMap", source.configMap?.name);
      add("Secret", source.secret?.name);
    }
  }

  for (const container of [...(spec.initContainers ?? []), ...(spec.containers ?? [])]) {
    for (const { valueFrom } of container.env ?? []) {
      add("ConfigMap", valueFrom?.configMapKeyRef?.name);
      add("Secret", valueFrom?.secretKeyRef?.name);
    }

    for (const { configMapRef, secretRef } of container.envFrom ?? []) {
      add("ConfigMap", configMapRef?.name);
      add("Secret", secretRef?.name);
    }
  }

  return found;
};

/** Marks the objects without a connection that they should have. */
const addGaps = (
  { objects, expectations = [], isListed, isComplete = isListed, namespaces }: GraphInput,
  nodes: Map<string, GraphNode>,
  edges: Iterable<GraphEdge>,
  outOfSight: ReadonlyMap<string, Partial<Record<Side, ResourceMapObjectRef>>>,
) => {
  const readers = Map.groupBy(expectations, kindKeyOf);

  if (readers.size === 0 && outOfSight.size === 0) return;

  /** The kinds that each object is connected with. */
  const connected = { before: new Map<string, Set<string>>(), after: new Map<string, Set<string>>() };
  const connect = (side: Side, id: string, other: string) => {
    const kindKey = kindKeyOf(nodes.get(other) as GraphNode);
    const kinds = connected[side].get(id);

    if (kinds) kinds.add(kindKey);
    else connected[side].set(id, new Set([kindKey]));
  };

  for (const { source, target } of edges) {
    connect("after", source, target);
    connect("before", target, source);
  }

  for (const object of objects) {
    const id = nodeId(refOf(object));
    const node = nodes.get(id);
    const expected = (readers.get(kindKeyOf(object)) ?? []).map(({ expects }) => expects(object));
    const named = outOfSight.get(id);

    if (!node || (expected.length === 0 && !named)) continue;

    const gapOn = (side: Side): Gap | undefined => {
      const kinds = connected[side].get(id);
      const wanted = expected.find((expectations) => expectations[side])?.[side];
      const other = named?.[side];

      if (wanted ? wanted.kinds.some((kind) => kinds?.has(kindKeyOf(kind))) : kinds) return undefined;

      if (other) {
        return {
          text: `${other.kind} in ${other.namespace}`,
          detail: `The ${other.kind} ${other.name} is in the namespace ${other.namespace}, which is not selected`,
          isSuspicious: false,
        };
      }

      if (!wanted?.kinds.every((kind) => isComplete(kindKeyOf(kind)))) return undefined;

      const text = `no ${wanted.what}`;

      if (wanted.isInAnyNamespace && namespaces) {
        return {
          text: `${text} here`,
          detail: `There is ${text} in the selected namespaces, but it can be in another one`,
          isSuspicious: false,
        };
      }

      return {
        text,
        detail: side === "after" ? `It leads to ${text}` : `There is ${text} that leads to it`,
        isSuspicious: true,
      };
    };
    const gaps = Object.fromEntries(
      sides.flatMap((side) => {
        const gap = gapOn(side);

        return gap ? [[side, gap]] : [];
      }),
    );

    if (Object.keys(gaps).length > 0) nodes.set(id, { ...node, gaps });
  }
};

/**
 * Builds the graph of the objects. Every lookup goes through an index, so the time grows with the number of the
 * objects and their relations, not with the number of pairs: a cluster can have tens of thousands of pods.
 */
export const buildGraph = (input: GraphInput): ResourceGraph => {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const byUid = new Map<string, string>();
  const pods = new LabelIndex();
  const workloads = new LabelIndex();
  /** The objects that others name, on a side of them, and that are in a namespace the map does not show. */
  const outOfSight = new Map<string, Partial<Record<Side, ResourceMapObjectRef>>>();

  const addEdge = (source: string, target: string, label: string) => {
    if (source !== target && nodes.has(source) && nodes.has(target)) {
      edges.set(`${source} ${target}`, { source, target, label });
    }
  };

  /** The node of an object that is not loaded, when the map may draw one for it. */
  const addReference = (ref: ResourceMapObjectRef) => {
    const id = nodeId(ref);

    if (!nodes.has(id)) {
      const placeholder = input.referenceKinds.has(kindKeyOf(ref))
        ? "reference"
        : input.isListed(kindKeyOf(ref))
          ? "missing"
          : "unreadable";

      nodes.set(id, {
        ...ref,
        id,
        health: placeholder === "missing" ? "error" : "unknown",
        placeholder,
        selfLink: placeholder === "reference" ? input.linkOf?.(ref) : undefined,
      });
    }

    return id;
  };

  /** Connects an object with one that it names, which is drawn as not found when it does not exist. */
  const addNamed = (id: string, ref: ResourceMapObjectRef, label: string, side: Side = "after") => {
    const other = nodeId(ref);

    if (!nodes.has(other)) {
      const kindKey = kindKeyOf(ref);
      const isReference = input.referenceKinds.has(kindKey);

      if (!isReference && !input.isListed(kindKey)) return;

      if (!isReference && ref.namespace !== undefined && input.namespaces && !input.namespaces.has(ref.namespace)) {
        outOfSight.set(id, { [side]: ref, ...outOfSight.get(id) });

        return;
      }

      addReference(ref);
    }

    if (side === "before") addEdge(other, id, label);
    else addEdge(id, other, label);
  };

  const statusReaders = new Map(input.statuses?.map((reader) => [kindKeyOf(reader), reader.statusOf]));

  for (const object of input.objects) {
    const ref = refOf(object);
    const statusOf = statusReaders.get(kindKeyOf(ref)) ?? healthOf;
    const id = nodeId(ref);

    nodes.set(id, { ...ref, id, labels: object.metadata.labels, ...statusOf(object), selfLink: object.selfLink });
    byUid.set(object.getId(), id);

    if (kindKeyOf(ref) === "/Pod") pods.add(object, object.metadata.labels);

    if (serviceWorkloads.has(kindKeyOf(ref))) {
      workloads.add(
        object,
        (object.spec as { template?: { metadata?: { labels?: Labels } } })?.template?.metadata?.labels,
      );
    }
  }

  for (const ref of input.refs ?? []) addReference(ref);

  const relationsByKind = Map.groupBy(input.relations, kindKeyOf);

  for (const object of input.objects) {
    const id = nodeId(refOf(object));
    const kindKey = kindKeyOf(object);
    const namespace = object.getNs();

    for (const owner of object.metadata.ownerReferences ?? []) {
      const ownerId = byUid.get(owner.uid);

      if (ownerId) addEdge(ownerId, id, "owns");
    }

    // The references of a pod with an owner are those of the template of its owner, which draws them once.
    if (kindKey !== "/Pod" || !object.metadata.ownerReferences?.length) {
      const isTopOwner = !object.metadata.ownerReferences?.some((owner) => byUid.has(owner.uid));
      const podSpec = isTopOwner ? podSpecOf(object) : undefined;

      for (const { kind, name } of podSpec ? referencesOf(podSpec).values() : []) {
        const ref = { apiVersion: "v1", kind, name, namespace };

        if (input.referenceKinds.has(kindKeyOf(ref))) addEdge(id, addReference(ref), "uses");
        else addEdge(id, nodeId(ref), "uses");
      }

      if (podSpec) {
        const name = podSpec.serviceAccountName || "default";

        addEdge(id, nodeId({ apiVersion: "v1", kind: "ServiceAccount", name, namespace }), "uses");
      }
    }

    // The claims of a StatefulSet are made from its templates, one for each pod, so only the pods name them.
    if (kindKey === "/Pod" && object.metadata.ownerReferences?.some((owner) => owner.kind === "StatefulSet")) {
      for (const { kind, name } of referencesOf(object.spec as PodSpec).values()) {
        if (kind === "PersistentVolumeClaim") addEdge(id, nodeId({ apiVersion: "v1", kind, name, namespace }), "uses");
      }
    }

    if (kindKey === "/PersistentVolumeClaim" || kindKey === "/PersistentVolume") {
      const spec = object.spec as { volumeName?: string; storageClassName?: string } | undefined;

      // A claim without a volume waits for its class to make one.
      if (spec?.volumeName) {
        addEdge(id, nodeId({ apiVersion: "v1", kind: "PersistentVolume", name: spec.volumeName }), "is bound to");
      } else if (spec?.storageClassName) {
        const ref = { apiVersion: "storage.k8s.io/v1", kind: "StorageClass", name: spec.storageClassName };

        addEdge(id, nodeId(ref), "is of");
      }
    }

    if (kindKey === "/Service") {
      const selector = (object.spec as { selector?: Labels })?.selector ?? {};

      // A workload that has no pods now, such as one scaled to zero, is still the one behind the Service.
      for (const selected of [...pods.select(namespace, selector), ...workloads.select(namespace, selector)]) {
        addEdge(id, nodeId(refOf(selected)), "selects");
      }
    }

    if (kindKey === "networking.k8s.io/Ingress") {
      const spec = object.spec as {
        defaultBackend?: { service?: { name?: string } };
        rules?: { http?: { paths?: { backend?: { service?: { name?: string } } }[] } }[];
      };
      const backends = [
        spec?.defaultBackend,
        ...(spec?.rules ?? []).flatMap((rule) => (rule.http?.paths ?? []).map((path) => path.backend)),
      ];

      for (const backend of backends) {
        const name = backend?.service?.name;

        if (name) addNamed(id, { apiVersion: "v1", kind: "Service", name, namespace }, "routes to");
      }
    }

    if (kindKey === `${rbacGroup}/RoleBinding` || kindKey === `${rbacGroup}/ClusterRoleBinding`) {
      const { subjects, roleRef } = object as RoleBindingFields;

      for (const { kind, name, namespace: subjectNamespace } of subjects ?? []) {
        const subject =
          kind === "ServiceAccount"
            ? { apiVersion: "v1", kind, name, namespace: subjectNamespace ?? namespace }
            : { apiVersion: `${rbacGroup}/v1`, kind, name };

        addEdge(input.referenceKinds.has(kindKeyOf(subject)) ? addReference(subject) : nodeId(subject), id, "is in");
      }

      if (roleRef) {
        const roleNamespace = roleRef.kind === "Role" ? namespace : undefined;

        addEdge(
          id,
          nodeId({ apiVersion: `${rbacGroup}/v1`, kind: roleRef.kind, name: roleRef.name, namespace: roleNamespace }),
          "grants",
        );
      }
    }

    for (const relation of relationsByKind.get(kindKey) ?? []) {
      for (const { ref, label = "relates to", direction } of relation.relate(object)) {
        addNamed(id, ref, label, direction === "from" ? "before" : "after");
      }
    }
  }

  addGaps(input, nodes, edges.values(), outOfSight);

  return { nodes, edges: [...edges.values()] };
};
