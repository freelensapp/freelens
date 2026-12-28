/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { detailOf } from "./detail";
import { healthOf, shortStatusOf } from "./health";
import { groupOf, kindKeyOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

import type {
  Gap,
  GraphEdge,
  GraphInput,
  GraphNode,
  ResourceGraph,
  ResourceMapObjectRef,
  ResourceMapTextReader,
} from "./types";

/** The id of a node: the version is not part of it, as one object is served in every version of its kind. */
export const nodeId = ({ apiVersion, kind, name, namespace }: ResourceMapObjectRef) =>
  `${groupOf(apiVersion)}/${kind}/${namespace ?? ""}/${name}`;

export const refOf = (object: KubeObject): ResourceMapObjectRef => ({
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

interface VolumeFields {
  readonly volumeName?: string;
  readonly storageClassName?: string;
  readonly claimRef?: { readonly name?: string; readonly namespace?: string };
}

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

/**
 * The bindings that Kubernetes makes in every cluster also name the accounts of controllers that this one does not run.
 */
const isBuiltIn = (object: KubeObject) => object.metadata.labels?.["kubernetes.io/bootstrapping"] !== undefined;

/** A pod that has ended needs nothing that it names anymore, and a claim can be deleted before it. */
const hasEnded = (object: KubeObject) =>
  object.kind === "Pod" && ["Succeeded", "Failed"].includes((object.status as { phase?: string })?.phase ?? "");

/**
 * Reads a text with the functions of the entries, and with that of the host when none of them says anything. The last
 * entry wins, as extensions add theirs after those of the host.
 */
const textReader = (
  readers: readonly ResourceMapTextReader[] = [],
  textOfHost: (object: KubeObject) => string | undefined,
) => {
  const byKind = Map.groupBy([...readers].reverse(), kindKeyOf);

  return (object: KubeObject) => {
    for (const { textOf } of byKind.get(kindKeyOf(object)) ?? []) {
      const text: unknown = textOf(object);

      if (typeof text === "string" && text) return text;
    }

    return textOfHost(object);
  };
};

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

/**
 * Connects a StatefulSet with the claims that it keeps for the pods it does not have now, as when it is scaled down. No
 * pod names them then, and only their names tell what they are for.
 */
const addUnusedClaims = (
  objects: readonly KubeObject[],
  edges: ReadonlyMap<string, GraphEdge>,
  addEdge: (source: string, target: string, label: string) => void,
) => {
  const used = new Set([...edges.values()].map(({ target }) => target));
  const keepers = new Map<string, string>();

  for (const object of objects) {
    if (kindKeyOf(object) !== "apps/StatefulSet") continue;

    const { volumeClaimTemplates = [] } = (object.spec ?? {}) as {
      volumeClaimTemplates?: readonly { metadata?: { name?: string } }[];
    };

    for (const { metadata } of volumeClaimTemplates) {
      keepers.set(`${object.getNs()}/${metadata?.name}-${object.getName()}`, nodeId(refOf(object)));
    }
  }

  for (const object of keepers.size > 0 ? objects : []) {
    if (kindKeyOf(object) !== "/PersistentVolumeClaim") continue;

    const id = nodeId(refOf(object));
    const keeper = keepers.get(`${object.getNs()}/${object.getName().replace(/-\d+$/, "")}`);

    if (keeper && !used.has(id)) addEdge(keeper, id, "keeps");
  }
};

/** Marks the objects without a connection that they should have. */
const addGaps = (
  { objects, expectations = [], isListed, isComplete = isListed, hiddenKinds, namespaces }: GraphInput,
  nodes: Map<string, GraphNode>,
  edges: Iterable<GraphEdge>,
  outOfSight: ReadonlyMap<string, Partial<Record<Side, ResourceMapObjectRef>>>,
) => {
  const readers = Map.groupBy(expectations, kindKeyOf);

  if (readers.size === 0 && outOfSight.size === 0) return;

  const next = { before: new Map<string, string[]>(), after: new Map<string, string[]>() };
  const connect = (side: Side, id: string, other: string) => {
    const others = next[side].get(id);

    if (others) others.push(other);
    else next[side].set(id, [other]);
  };

  for (const { source, target } of edges) {
    connect("after", source, target);
    connect("before", target, source);
  }

  /** The kinds an object is connected with. What the map does not show, such as a ReplicaSet, only leads to others. */
  const connectedKindsOf = (side: Side, id: string) => {
    const kinds = new Set<string>();
    const ways = new Set(next[side].get(id));

    // A set visits what is added to it while it is walked.
    for (const other of ways) {
      const kindKey = kindKeyOf(nodes.get(other) as GraphNode);

      if (hiddenKinds?.has(kindKey)) next[side].get(other)?.forEach((further) => ways.add(further));
      else kinds.add(kindKey);
    }

    return kinds;
  };

  for (const object of objects) {
    const id = nodeId(refOf(object));
    const node = nodes.get(id);
    const expected = (readers.get(kindKeyOf(object)) ?? []).map(({ expects }) => expects(object));
    const named = outOfSight.get(id);

    if (!node || (expected.length === 0 && !named)) continue;

    const gapOn = (side: Side): Gap | undefined => {
      const kinds = connectedKindsOf(side, id);
      const wanted = expected.find((expectations) => expectations[side])?.[side];
      const other = named?.[side];

      if (wanted ? wanted.kinds.some((kind) => kinds.has(kindKeyOf(kind))) : kinds.size > 0) return undefined;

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
  const byUid = new Map<string, { id: string; object: KubeObject }>();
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

  /**
   * Whether an owner on the map names in its template what the object uses, so that it is drawn once and not for each
   * pod. The owner of a pod can also be of a kind that the map does not load, such as the one of an operator.
   */
  const isDrawnByOwner = (object: KubeObject, seen = new Set<KubeObject>()): boolean =>
    (object.metadata.ownerReferences ?? []).some(({ uid }) => {
      const owner = byUid.get(uid)?.object;

      if (!owner || seen.has(owner)) return false;

      seen.add(owner);

      return (podSpecOf(owner) && !input.hiddenKinds?.has(kindKeyOf(owner))) || isDrawnByOwner(owner, seen);
    });

  const readShortStatus = textReader(input.shortStatuses, shortStatusOf);
  const readDetail = textReader(input.details, detailOf);
  const statusReaders = new Map(input.statuses?.map((reader) => [kindKeyOf(reader), reader.statusOf]));

  for (const object of input.objects) {
    const ref = refOf(object);
    const statusOf = statusReaders.get(kindKeyOf(ref)) ?? healthOf;
    const id = nodeId(ref);

    nodes.set(id, {
      ...ref,
      id,
      labels: object.metadata.labels,
      ...statusOf(object),
      shortStatus: readShortStatus(object),
      detail: readDetail(object),
      selfLink: object.selfLink,
    });
    byUid.set(object.getId(), { id, object });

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
      const known = byUid.get(owner.uid);

      if (known) addEdge(known.id, id, "owns");
    }

    const addUsed = (ref: ResourceMapObjectRef) => {
      if (hasEnded(object) && !input.referenceKinds.has(kindKeyOf(ref))) addEdge(id, nodeId(ref), "uses");
      else addNamed(id, ref, "uses");
    };
    const podSpec = input.hiddenKinds?.has(kindKey) ? undefined : podSpecOf(object);

    if (podSpec && !isDrawnByOwner(object)) {
      for (const { kind, name } of referencesOf(podSpec).values()) addUsed({ apiVersion: "v1", kind, name, namespace });

      addUsed({ apiVersion: "v1", kind: "ServiceAccount", name: podSpec.serviceAccountName || "default", namespace });
    } else if (kindKey === "/Pod" && object.metadata.ownerReferences?.some(({ kind }) => kind === "StatefulSet")) {
      // The claims of a StatefulSet are made from its templates, one for each pod, so only the pods name them.
      for (const { kind, name } of referencesOf(object.spec as PodSpec).values()) {
        if (kind === "PersistentVolumeClaim") addUsed({ apiVersion: "v1", kind, name, namespace });
      }
    }

    if (kindKey === "/PersistentVolumeClaim" || kindKey === "/PersistentVolume") {
      const spec = object.spec as VolumeFields | undefined;
      const storageClass = {
        apiVersion: "storage.k8s.io/v1",
        kind: "StorageClass",
        name: spec?.storageClassName ?? "",
      };

      if (spec?.volumeName) {
        addNamed(id, { apiVersion: "v1", kind: "PersistentVolume", name: spec.volumeName }, "is bound to");
      } else if (spec?.storageClassName) {
        // A claim without a volume waits for its class to make one. A volume made by hand can have a class in name only.
        if (kindKey === "/PersistentVolumeClaim") addNamed(id, storageClass, "is of");
        else addEdge(id, nodeId(storageClass), "is of");
      }

      // A volume that outlives its claim keeps its data, and takes no other claim until someone cleans it up.
      if (spec?.claimRef?.name && (object.status as { phase?: string })?.phase === "Released") {
        const { name, namespace: claimNamespace } = spec.claimRef;
        const claim = { apiVersion: "v1", kind: "PersistentVolumeClaim", name, namespace: claimNamespace };

        const known = nodes.get(nodeId(claim));

        // A new claim of the same name is not the one that the volume belonged to.
        if (!known || known.placeholder) addNamed(id, claim, "was bound to", "before");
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
        if (kind !== "ServiceAccount") {
          addNamed(id, { apiVersion: `${rbacGroup}/v1`, kind, name }, "is in", "before");
          continue;
        }

        const account = { apiVersion: "v1", kind, name, namespace: subjectNamespace ?? namespace };

        if (isBuiltIn(object)) addEdge(nodeId(account), id, "is in");
        else addNamed(id, account, "is in", "before");
      }

      if (roleRef) {
        const { kind, name } = roleRef;

        addNamed(
          id,
          { apiVersion: `${rbacGroup}/v1`, kind, name, namespace: kind === "Role" ? namespace : undefined },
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

  addUnusedClaims(input.objects, edges, addEdge);
  addGaps(input, nodes, edges.values(), outOfSight);

  return { nodes, edges: [...edges.values()] };
};
