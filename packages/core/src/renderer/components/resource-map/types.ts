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
}

/**
 * The relations of the objects of a kind that the map does not know by itself. An object it relates to is drawn
 * only when it is on the map.
 */
export interface ResourceMapRelation {
  readonly kind: string;
  readonly relate: (object: KubeObject) => readonly ResourceMapRelated[];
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
  readonly status?: string;
  readonly selfLink?: string;
  /**
   * Set for a node without an object: `reference` when its kind is drawn from the references to it alone,
   * `missing` when its kind was listed without it, and `unreadable` when its kind could not be listed.
   */
  readonly placeholder?: "reference" | "missing" | "unreadable";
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
  /** The kinds drawn from the references to them, without loading them. */
  readonly referenceKinds: ReadonlySet<string>;
  readonly relations: readonly ResourceMapRelation[];
  /** Whether the kind could be listed in the namespace. */
  readonly isListed: (kind: string, namespace: string | undefined) => boolean;
}
