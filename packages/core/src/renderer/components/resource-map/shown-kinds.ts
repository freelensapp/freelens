/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { ResourceGraph } from "./types";

/** A kind that the user can hide on a map. */
export interface ShownKind {
  readonly key: string;
  readonly kind: string;
  /** Tells two kinds of the same name apart. */
  readonly apiVersion: string;
  /** How many objects of it the map has, hidden ones included. */
  readonly count: number;
}

export interface ShownKindsParams {
  /** Everything the map has loaded. The kinds come from it, so that the list stays the same on a narrowed map. */
  readonly graph: ResourceGraph;
  /** The part of the graph that the map is narrowed to. The objects are counted in it. */
  readonly part: ResourceGraph;
  /** The kinds that are never shown. */
  readonly hiddenKinds: ReadonlySet<string>;
  /** The ids of the objects that are left out. */
  readonly excluded?: ReadonlySet<string>;
}

/** The kinds on a map by their names, with the number of their objects. */
export const shownKindsOf = ({ graph, part, hiddenKinds, excluded }: ShownKindsParams): ShownKind[] => {
  const kinds = new Map<string, ShownKind>();

  for (const { id, kind, apiVersion } of graph.nodes.values()) {
    const key = kindKeyOf({ kind, apiVersion });

    if (hiddenKinds.has(key) || excluded?.has(id)) continue;

    const count = (kinds.get(key)?.count ?? 0) + (part.nodes.has(id) ? 1 : 0);

    kinds.set(key, { key, kind, apiVersion, count });
  }

  return [...kinds.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
};
