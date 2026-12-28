/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { detailOf } from "./detail";
import { gapsOf, type OutOfSight, type Side } from "./gaps";
import { healthOf, shortStatusOf } from "./health";
import { kindKeyOf } from "./kind-key";
import { LabelIndex, type Labels } from "./label-index";
import { nodeId, refOf } from "./object-ref";
import { type PodSpec, podSpecOf, referencesOf } from "./pod-spec";

import type { KubeObject } from "@freelensapp/kube-object";

import type {
  GraphEdge,
  GraphInput,
  GraphNode,
  ResourceGraph,
  ResourceMapObjectRef,
  ResourceMapRelated,
} from "./types";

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

interface ServiceAccountFields {
  readonly imagePullSecrets?: readonly { readonly name?: string }[];
}

interface Backend {
  readonly service?: { readonly name?: string };
}

interface IngressFields {
  readonly tls?: readonly { readonly secretName?: string }[];
  readonly defaultBackend?: Backend;
  readonly rules?: readonly { readonly http?: { readonly paths?: readonly { readonly backend?: Backend }[] } }[];
}

const phaseOf = (object: KubeObject) => (object.status as { phase?: string } | undefined)?.phase;

/**
 * The bindings that Kubernetes makes in every cluster also name the accounts of controllers that this one does not run.
 */
export const isBuiltIn = (object: KubeObject) => object.metadata.labels?.["kubernetes.io/bootstrapping"] !== undefined;

const isComplete = (object: KubeObject) =>
  (object.status as { conditions?: readonly { type?: string; status?: string }[] } | undefined)?.conditions?.some(
    ({ type, status }) => type === "Complete" && status === "True",
  ) === true;

/**
 * A pod or a job that has ended needs nothing that it names anymore, and that can be deleted before it. A job that failed
 * can have done so for want of what it names.
 */
const hasEnded = (object: KubeObject) =>
  object.kind === "Pod"
    ? ["Succeeded", "Failed"].includes(phaseOf(object) ?? "")
    : kindKeyOf(object) === "batch/Job" && isComplete(object);

const serviceWorkloads = new Set(["apps/Deployment", "apps/StatefulSet", "apps/DaemonSet"]);

/** Collects the nodes and the lines between them. */
class GraphDraft {
  readonly nodes = new Map<string, GraphNode>();
  readonly edges = new Map<string, GraphEdge>();
  readonly outOfSight = new Map<string, Partial<Record<Side, ResourceMapObjectRef>>>() satisfies OutOfSight;

  constructor(private readonly input: GraphInput) {}

  addEdge(source: string, target: string, label: string, isOptional = false) {
    if (source !== target && this.nodes.has(source) && this.nodes.has(target)) {
      this.edges.set(`${source} ${target}`, { source, target, label, ...(isOptional && { isOptional }) });
    }
  }

  /** Connects an object with one that its kind says it is connected with. What the map knows by itself comes first. */
  addDescribed(id: string, { ref, label = "is connected with", direction, optional = false }: ResourceMapRelated) {
    const other = nodeId(ref);
    const side = direction === "from" ? "before" : "after";
    const key = side === "before" ? `${other} ${id}` : `${id} ${other}`;

    const known = this.edges.get(key);

    if (known) {
      // It stays needed when any of the two says so.
      if (!optional) this.edges.set(key, { ...known, isOptional: false });

      return;
    }

    this.addNamed(id, ref, label, { side, isOptional: optional });

    const edge = this.edges.get(key);

    if (edge) this.edges.set(key, { ...edge, isDescribed: true });
  }

  /**
   * Connects an object with one that it names. That one is drawn by its name when its kind is only drawn from
   * references, and as not found when its kind was listed without it. `before` turns the arrow around.
   */
  addNamed(
    id: string,
    ref: ResourceMapObjectRef,
    label: string,
    { side = "after", isOptional = false }: { side?: Side; isOptional?: boolean } = {},
  ) {
    const other = nodeId(ref);

    if (!this.nodes.has(other) && !this.addPlaceholder(other, ref)) {
      // The map can still say where the other one is.
      if (this.isOutOfSight(ref)) this.outOfSight.set(id, { [side]: ref, ...this.outOfSight.get(id) });

      return;
    }

    if (side === "before") this.addEdge(other, id, label, isOptional);
    else this.addEdge(id, other, label, isOptional);
  }

  /** Draws an object that the map was asked for, whether anything is known about it or not. */
  addAsked(ref: ResourceMapObjectRef) {
    const id = nodeId(ref);

    if (!this.nodes.has(id) && !this.addPlaceholder(id, ref)) {
      this.nodes.set(id, { ...ref, id, health: "unknown", placeholder: "unreadable" });
    }
  }

  /** Whether an object is in a namespace that the map does not show. */
  private isOutOfSight({ namespace, ...kind }: ResourceMapObjectRef): boolean {
    const { isListed, namespaces } = this.input;

    return isListed(kindKeyOf(kind)) && namespace !== undefined && namespaces?.has(namespace) === false;
  }

  /** Whether the map may draw an object that is not loaded: it says nothing about one that it could not see. */
  private addPlaceholder(id: string, ref: ResourceMapObjectRef): boolean {
    const { referenceKinds, hiddenKinds, isListed, linkOf } = this.input;
    const kindKey = kindKeyOf(ref);

    if (referenceKinds.has(kindKey)) {
      this.nodes.set(id, { ...ref, id, health: "unknown", placeholder: "reference", selfLink: linkOf?.(ref) });

      return true;
    }

    if (!isListed(kindKey) || hiddenKinds?.has(kindKey) || this.isOutOfSight(ref)) return false;

    this.nodes.set(id, { ...ref, id, health: "error", placeholder: "missing" });

    return true;
  }
}

/** Connects a claim or a volume with the volume, the class or the claim that it names. */
const addStorage = (draft: GraphDraft, object: KubeObject, id: string) => {
  const { volumeName, storageClassName, claimRef } = (object.spec ?? {}) as VolumeFields;

  if (volumeName) {
    draft.addNamed(id, { apiVersion: "v1", kind: "PersistentVolume", name: volumeName }, "is bound to");
  } else if (storageClassName) {
    const storageClass = { apiVersion: "storage.k8s.io/v1", kind: "StorageClass", name: storageClassName };

    // A claim without a volume waits for its class to make one. A volume made by hand can have a class in name only.
    if (kindKeyOf(object) === "/PersistentVolumeClaim") draft.addNamed(id, storageClass, "is of");
    else draft.addEdge(id, nodeId(storageClass), "is of");
  }

  // A volume that outlives its claim keeps its data, and takes no other claim until someone cleans it up.
  if (claimRef?.name && phaseOf(object) === "Released") {
    const { name, namespace } = claimRef;
    const claim = { apiVersion: "v1", kind: "PersistentVolumeClaim", name, namespace };
    const known = draft.nodes.get(nodeId(claim));

    // A new claim of the same name is not the one that the volume belonged to.
    if (!known || known.placeholder) draft.addNamed(id, claim, "was bound to", { side: "before" });
  }
};

/** Connects an object with a Secret that it names in its own namespace. */
const addSecret = (draft: GraphDraft, object: KubeObject, id: string, name: string | undefined) => {
  if (name) draft.addNamed(id, { apiVersion: "v1", kind: "Secret", name, namespace: object.getNs() }, "uses");
};

/** Connects an Ingress with the Services of its backends, the default one included, and with its certificates. */
const addIngress = (draft: GraphDraft, object: KubeObject, id: string) => {
  const { defaultBackend, rules = [], tls = [] } = (object.spec ?? {}) as IngressFields;
  const backends = [defaultBackend, ...rules.flatMap((rule) => (rule.http?.paths ?? []).map((path) => path.backend))];

  for (const backend of backends) {
    const name = backend?.service?.name;

    if (name) {
      draft.addNamed(id, { apiVersion: "v1", kind: "Service", name, namespace: object.getNs() }, "routes to");
    }
  }

  for (const { secretName } of tls) addSecret(draft, object, id, secretName);
};

/** Connects a binding with its subjects, which are before it, and with the role that it grants them. */
const addBinding = (draft: GraphDraft, object: KubeObject, id: string) => {
  const { subjects, roleRef } = object as RoleBindingFields;
  const namespace = object.getNs();

  for (const { kind, name, namespace: subjectNamespace } of subjects ?? []) {
    if (kind !== "ServiceAccount") {
      draft.addNamed(id, { apiVersion: `${rbacGroup}/v1`, kind, name }, "is in", { side: "before" });
      continue;
    }

    const account = { apiVersion: "v1", kind, name, namespace: subjectNamespace ?? namespace };

    if (isBuiltIn(object)) draft.addEdge(nodeId(account), id, "is in");
    else draft.addNamed(id, account, "is in", { side: "before" });
  }

  if (roleRef) {
    const { kind, name } = roleRef;

    draft.addNamed(
      id,
      { apiVersion: `${rbacGroup}/v1`, kind, name, namespace: kind === "Role" ? namespace : undefined },
      "grants",
    );
  }
};

/**
 * Connects a StatefulSet with the claims that it keeps for the pods it does not have now, as when it is scaled down. No
 * pod names them then, and only their names tell what they are for.
 */
const addUnusedClaims = (draft: GraphDraft, objects: readonly KubeObject[]) => {
  const used = new Set([...draft.edges.values()].map(({ target }) => target));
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

  if (keepers.size === 0) return;

  for (const object of objects) {
    if (kindKeyOf(object) !== "/PersistentVolumeClaim") continue;

    const id = nodeId(refOf(object));
    const keeper = keepers.get(`${object.getNs()}/${object.getName().replace(/-\d+$/, "")}`);

    if (keeper && !used.has(id)) draft.addEdge(keeper, id, "keeps");
  }
};

/**
 * Builds the graph of the objects. Every lookup goes through an index, so the time grows with the number of the
 * objects and their relations, not with the number of pairs: a cluster can have tens of thousands of pods.
 */
export const buildGraph = (input: GraphInput): ResourceGraph => {
  const { objects, hiddenKinds, referenceKinds, readers } = input;
  const draft = new GraphDraft(input);
  const byUid = new Map<string, { id: string; object: KubeObject }>();
  const pods = new LabelIndex();
  const workloads = new LabelIndex();

  for (const object of objects) {
    const ref = refOf(object);
    const id = nodeId(ref);
    const kindKey = kindKeyOf(ref);
    const health = readers?.statusOf?.(object) ?? healthOf(object);

    draft.nodes.set(id, {
      ...ref,
      id,
      labels: object.metadata.labels,
      ...health,
      shortStatus: readers?.shortStatusOf?.(object) ?? shortStatusOf(health),
      detail: readers?.detailOf?.(object) ?? detailOf(object),
      selfLink: object.selfLink,
    });
    byUid.set(object.getId(), { id, object });

    if (kindKey === "/Pod") pods.add(object, object.metadata.labels);

    if (serviceWorkloads.has(kindKey)) {
      const { template } = (object.spec ?? {}) as { template?: { metadata?: { labels?: Labels } } };

      workloads.add(object, template?.metadata?.labels);
    }
  }

  for (const ref of input.refs ?? []) draft.addAsked(ref);

  /**
   * Whether an owner on the map names in its template what the object uses, so that it is drawn once and not for each
   * pod. The owner of a pod can also be of a kind that the map does not load, such as the one of an operator.
   */
  const isDrawnByOwner = (object: KubeObject, seen = new Set<KubeObject>()): boolean =>
    (object.metadata.ownerReferences ?? []).some(({ uid }) => {
      const owner = byUid.get(uid)?.object;

      if (!owner || seen.has(owner)) return false;

      seen.add(owner);

      return (podSpecOf(owner) && !hiddenKinds?.has(kindKeyOf(owner))) || isDrawnByOwner(owner, seen);
    });

  /** Connects a workload with what its pods use, and a pod only with what its owner does not tell. */
  const addUses = (object: KubeObject, id: string) => {
    const kindKey = kindKeyOf(object);
    const namespace = object.getNs();
    const addUsed = (kind: string, name: string, isOptional = false) => {
      const ref = { apiVersion: "v1", kind, name, namespace };

      if (!hasEnded(object)) draft.addNamed(id, ref, "uses", { isOptional });
      else if (referenceKinds.has(kindKeyOf(ref))) draft.addNamed(id, ref, "uses", { isOptional: true });
      else draft.addEdge(id, nodeId(ref), "uses", true);
    };
    const podSpec = hiddenKinds?.has(kindKey) ? undefined : podSpecOf(object);

    if (podSpec && !isDrawnByOwner(object)) {
      for (const { kind, name, isOptional } of referencesOf(podSpec)) addUsed(kind, name, isOptional);

      addUsed("ServiceAccount", podSpec.serviceAccountName || "default");
    } else if (kindKey === "/Pod" && object.metadata.ownerReferences?.some(({ kind }) => kind === "StatefulSet")) {
      // The claims of a StatefulSet are made from its templates, one for each pod, so only the pods name them.
      for (const { kind, name } of referencesOf((object.spec ?? {}) as PodSpec)) {
        if (kind === "PersistentVolumeClaim") addUsed(kind, name);
      }
    }
  };

  /** Connects a Service with its pods, and with a workload that has none now, such as one scaled to zero. */
  const addSelected = (object: KubeObject, id: string) => {
    const { selector = {} } = (object.spec ?? {}) as { selector?: Labels };
    const namespace = object.getNs();

    for (const selected of [...pods.select(namespace, selector), ...workloads.select(namespace, selector)]) {
      draft.addEdge(id, nodeId(refOf(selected)), "selects");
    }
  };

  for (const object of objects) {
    const id = nodeId(refOf(object));

    for (const owner of object.metadata.ownerReferences ?? []) {
      const known = byUid.get(owner.uid);

      if (known) draft.addEdge(known.id, id, "owns");
    }

    addUses(object, id);

    switch (kindKeyOf(object)) {
      case "/Service":
        addSelected(object, id);
        break;
      case "/PersistentVolumeClaim":
      case "/PersistentVolume":
        addStorage(draft, object, id);
        break;
      case "networking.k8s.io/Ingress":
        addIngress(draft, object, id);
        break;
      // Its `secrets` are left out: no pod needs them, as its token is requested when it starts.
      case "/ServiceAccount":
        for (const { name } of (object as ServiceAccountFields).imagePullSecrets ?? []) {
          addSecret(draft, object, id, name);
        }
        break;
      case `${rbacGroup}/RoleBinding`:
      case `${rbacGroup}/ClusterRoleBinding`:
        addBinding(draft, object, id);
        break;
    }
  }

  addUnusedClaims(draft, objects);

  for (const object of readers?.relationsOf ? objects : []) {
    for (const related of readers?.relationsOf?.(object) ?? []) draft.addDescribed(nodeId(refOf(object)), related);
  }

  const { nodes, edges, outOfSight } = draft;

  for (const [id, gaps] of gapsOf({ input, nodes, edges: edges.values(), outOfSight })) {
    nodes.set(id, { ...(nodes.get(id) as GraphNode), gaps });
  }

  return { nodes, edges: [...edges.values()] };
};
