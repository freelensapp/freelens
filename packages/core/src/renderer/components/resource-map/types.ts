/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObject } from "@freelensapp/kube-object";

import type { KindReaders } from "./kind-readers";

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

/** A relation of an object to another one, which the map draws as an arrow from the first to the second. */
export interface ResourceMapRelated {
  readonly ref: ResourceMapObjectRef;
  /** The relation in a word or two, as it reads along the arrow, such as `manages`. */
  readonly label?: string;
  /**
   * `to` by default. `from` turns the arrow around, for an object that names what is before it, such as a route that
   * names its gateway.
   */
  readonly direction?: "to" | "from";
  /**
   * The object does without the other one, as a pod does without a Secret that it names with `optional: true`. The map
   * then does not mark it as not found, unless another object on the map needs it.
   */
  readonly optional?: boolean;
}

export interface ResourceMapStatus {
  /** The color of the object. */
  readonly health: "ok" | "warning" | "error" | "unknown";
  /** The status in a word or two. */
  readonly status?: string;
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
  /** It can be in another namespace than the object, so it may only be out of sight. */
  readonly isInAnyNamespace?: boolean;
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
  /** Unset when the other object is, or can be, in a namespace that the map does not show. */
  readonly isSuspicious: boolean;
}

export type Health = ResourceMapStatus["health"];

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
   * Set for a node without an object: `reference` when it is drawn from the references to it alone, which is all that is
   * known or needed, `missing` when something needs it and its kind, or the names of its kind, were listed without it,
   * and `unreadable` when its kind could not be listed.
   */
  readonly placeholder?: "reference" | "missing" | "unreadable";
  readonly gaps?: { readonly before?: Gap; readonly after?: Gap };
}

export interface GraphEdge {
  readonly source: string;
  readonly target: string;
  /** The relation in a word or two, such as `owns`. */
  readonly label: string;
  /** Set for a relation that a kind describes itself, whose label is a text and does not tell what the map does. */
  readonly isDescribed?: boolean;
  /** Set when the one that names the other does without it. */
  readonly isOptional?: boolean;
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
  /** What the kinds say about an object, besides what the map knows by itself. */
  readonly readers?: Partial<KindReaders>;
  /** The keys of the kinds that only connect others, and that the map does not show. */
  readonly hiddenKinds?: ReadonlySet<string>;
  /** The namespaces that the map shows, or all of them. */
  readonly namespaces?: ReadonlySet<string>;
}
