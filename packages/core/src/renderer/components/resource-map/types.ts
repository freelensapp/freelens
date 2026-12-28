/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObject } from "@freelensapp/kube-object";

/** Names one object. The namespace is left out for a cluster-scoped object. */
export interface ResourceMapObjectRef {
  readonly apiVersion: string;
  readonly kind: string;
  readonly name: string;
  readonly namespace?: string;
}

/** Names one kind of object. */
export interface ResourceMapKindRef {
  readonly kind: string;
  readonly apiVersion: string;
}

/** A relation of an object to another one, which the map draws from the first to the second. */
export interface ResourceMapRelated {
  readonly ref: ResourceMapObjectRef;
  /** The relation in a word or two, such as `manages`. */
  readonly label?: string;
  /**
   * `to` by default. `from` turns the arrow around, for an object that names what is before it, such as a route that
   * names its gateway.
   */
  readonly direction?: "to" | "from";
}

/**
 * The relations of the objects of a kind that the map does not know by itself. An object it names is drawn only when
 * its kind is on the map, and as not found when it does not exist.
 */
export interface ResourceMapRelation extends ResourceMapKindRef {
  readonly relate: (object: any) => readonly ResourceMapRelated[];
}

/** What the map shows a part of. */
export interface ResourceMapScope {
  /** Every namespace is selected. */
  readonly isWholeCluster: boolean;
}

/** Whether an object of a kind is shown only when it is connected with those of another one. */
export interface ResourceMapScopeReader extends ResourceMapKindRef {
  readonly isOnlyConnected: (object: any, scope: ResourceMapScope) => boolean;
}

export type Health = "ok" | "warning" | "error" | "unknown";

export interface ResourceMapStatus {
  /** The color of the object. */
  readonly health: Health;
  /** The status in a word or two. */
  readonly status?: string;
}

/** How to read the status of the objects of a kind that does not follow the convention of a `Ready` condition. */
export interface ResourceMapStatusReader extends ResourceMapKindRef {
  readonly statusOf: (object: any) => ResourceMapStatus;
}

/** How to read a short text about the objects of a kind. */
export interface ResourceMapTextReader extends ResourceMapKindRef {
  readonly textOf: (object: any) => string | undefined;
}

/** What an object should be connected with on one side of it. */
export interface ResourceMapExpected {
  /** What is missing without it, in a word or two, such as `Service`. */
  readonly what: string;
  /** The kinds it can be of. The map says nothing unless it knows all the objects of each of them. */
  readonly kinds: readonly ResourceMapKindRef[];
  /** It can be in another namespace than the object, so it may only be out of sight. */
  readonly isInAnyNamespace?: boolean;
}

export interface ResourceMapExpectations {
  /** What should lead to the object. */
  readonly before?: ResourceMapExpected;
  /** What the object should lead to. */
  readonly after?: ResourceMapExpected;
}

/** What the objects of a kind should be connected with. */
export interface ResourceMapExpectationReader extends ResourceMapKindRef {
  readonly expects: (object: any) => ResourceMapExpectations;
}

/** A side of an object on which nothing is connected, although something should be. */
export interface Gap {
  /** In a few words, such as `no Service`. */
  readonly text: string;
  readonly detail: string;
  /** Unset when the other object can be in a namespace that is not selected. */
  readonly isSuspicious: boolean;
}

export interface GraphNode {
  readonly id: string;
  readonly kind: string;
  readonly apiVersion: string;
  readonly name: string;
  readonly namespace?: string;
  readonly labels?: Readonly<Partial<Record<string, string>>>;
  readonly health: Health;
  readonly status?: string;
  /** The status in a few characters, for a bead. */
  readonly shortStatus?: string;
  /** What the object is, such as its version, and not how it does. */
  readonly detail?: string;
  readonly selfLink?: string;
  /**
   * Set for a node without an object: `reference` when its kind is drawn from the references to it alone,
   * `missing` when its kind was listed without it, and `unreadable` when its kind could not be listed.
   */
  readonly placeholder?: "reference" | "missing" | "unreadable";
  readonly gaps?: { readonly before?: Gap; readonly after?: Gap };
}

export interface GraphEdge {
  readonly source: string;
  readonly target: string;
  readonly label: string;
}

export interface ResourceGraph {
  readonly nodes: ReadonlyMap<string, GraphNode>;
  readonly edges: readonly GraphEdge[];
}

/** What the graph is built from. The builder reads no store, so it is a pure function of this. */
export interface GraphInput {
  /** The objects of the kinds that were loaded. */
  readonly objects: readonly KubeObject[];
  /** The explicit list of the map, whose objects are on it even when nothing loaded them. */
  readonly refs?: readonly ResourceMapObjectRef[];
  /** The keys of the kinds drawn from the references to them, without loading them. */
  readonly referenceKinds: ReadonlySet<string>;
  /** The API path of an object that is drawn from a reference, for its details. */
  readonly linkOf?: (ref: ResourceMapObjectRef) => string;
  readonly relations: readonly ResourceMapRelation[];
  readonly statuses?: readonly ResourceMapStatusReader[];
  readonly shortStatuses?: readonly ResourceMapTextReader[];
  readonly details?: readonly ResourceMapTextReader[];
  readonly expectations?: readonly ResourceMapExpectationReader[];
  /** Whether the kind could be listed. */
  readonly isListed: (kindKey: string) => boolean;
  /** Whether there is no other object of the kind than the given ones. By default when it could be listed. */
  readonly isComplete?: (kindKey: string) => boolean;
  /** The keys of the kinds that only connect others, and that the map does not show. */
  readonly hiddenKinds?: ReadonlySet<string>;
  /** The namespaces that the objects are from, or all of them. */
  readonly namespaces?: ReadonlySet<string>;
}
