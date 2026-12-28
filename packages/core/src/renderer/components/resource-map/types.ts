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

/** What a map shows a part of. */
export interface ResourceMapScope {
  /** Every namespace is selected. */
  readonly isWholeCluster: boolean;
}

/** What an object should be connected with on one side of it. */
export interface ResourceMapExpected {
  /** What is missing without it, in a word or two, such as `Service`. */
  readonly what: string;
  /** The kinds it can be of. The map says nothing unless it knows all the objects of each of them. */
  readonly kinds: readonly ResourceMapKindRef[];
}

export interface ResourceMapExpectations {
  /** What should lead to the object. */
  readonly before?: ResourceMapExpected;
  /** What the object should lead to. */
  readonly after?: ResourceMapExpected;
}

/** A side of an object on which nothing is connected, although something should be. */
export interface Gap {
  /** In a few words, such as `no Service`. */
  readonly text: string;
  readonly detail: string;
  /** Unset when the other object is in a namespace that the map does not show. */
  readonly isSuspicious: boolean;
}

export type Health = "ok" | "warning" | "error" | "unknown";

export interface GraphNode {
  readonly id: string;
  readonly kind: string;
  readonly apiVersion: string;
  readonly name: string;
  readonly namespace?: string;
  readonly labels?: Readonly<Partial<Record<string, string>>>;
  readonly health: Health;
  /** The status in a word or two. */
  readonly status?: string;
  /** The status in a few characters, for a bead, when the color of the health does not say enough. */
  readonly shortStatus?: string;
  /** What the object is, such as its version, and not how it does. */
  readonly detail?: string;
  readonly selfLink?: string;
  /**
   * Set for a node without an object: `reference` when its kind is drawn from the references to it alone, `missing`
   * when its kind was listed without it, and `unreadable` when its kind could not be listed.
   */
  readonly placeholder?: "reference" | "missing" | "unreadable";
  readonly gaps?: { readonly before?: Gap; readonly after?: Gap };
}

export interface GraphEdge {
  readonly source: string;
  readonly target: string;
  /** The relation in a word or two, such as `owns`. */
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
  /** The objects that the map was asked for, which are on it even when nothing loaded them. */
  readonly refs?: readonly ResourceMapObjectRef[];
  /** The keys of the kinds drawn from the references to them, without loading them. */
  readonly referenceKinds: ReadonlySet<string>;
  /** The API path of an object that is drawn from a reference, for its details. */
  readonly linkOf?: (ref: ResourceMapObjectRef) => string;
  /** Whether the kind could be listed. */
  readonly isListed: (kindKey: string) => boolean;
  /** Whether there is no other object of the kind than the given ones. By default when it could be listed. */
  readonly isComplete?: (kindKey: string) => boolean;
  /** What an object should be connected with. */
  readonly expectsOf?: (object: KubeObject) => ResourceMapExpectations | undefined;
  /** The keys of the kinds that only connect others, and that the map does not show. */
  readonly hiddenKinds?: ReadonlySet<string>;
  /** The namespaces that the map shows, or all of them. */
  readonly namespaces?: ReadonlySet<string>;
}
