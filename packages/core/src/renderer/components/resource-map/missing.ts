/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { keyOfNameList, type NamedKind, type NameList } from "../../../features/object-names/common/object-names";
import { kindKeyOf } from "./kind-key";

import type { GraphNode, ResourceGraph } from "./types";

/** The kinds that are drawn from references and whose names can be listed. A user or a group is no object. */
const namedKinds: ReadonlyMap<string, NamedKind> = new Map([
  ["/ConfigMap", "ConfigMap"],
  ["/Secret", "Secret"],
]);

/** The list that says whether an object exists which is drawn from the references to it. */
const nameListOf = (node: GraphNode): NameList | undefined => {
  const kind = node.placeholder === "reference" ? namedKinds.get(kindKeyOf(node)) : undefined;

  return kind && node.namespace ? { kind, namespace: node.namespace } : undefined;
};

/**
 * The ids of what has to exist: what the map was asked for, and what an object on the map names without calling it
 * optional. One reference is enough, whatever the others say.
 */
export const neededIdsOf = ({ edges }: ResourceGraph, asked: readonly string[] = []): ReadonlySet<string> => {
  const needed = new Set(asked);

  // Nothing is known about a placeholder but its name, so it is always the other end that names it.
  for (const { source, target, isOptional } of edges) {
    if (!isOptional) needed.add(source).add(target);
  }

  return needed;
};

/** The lists that tell which of the needed objects do not exist, each once. */
export const neededNameListsOf = ({ nodes }: ResourceGraph, neededIds: ReadonlySet<string>): NameList[] => {
  const lists = new Map<string, NameList>();

  for (const node of nodes.values()) {
    const list = neededIds.has(node.id) ? nameListOf(node) : undefined;

    if (list) lists.set(keyOfNameList(list), list);
  }

  return [...lists.values()];
};

/**
 * Marks the needed objects that are not among the names of their namespace, and takes the mark from those that do not
 * exist and that nothing needs. The map says nothing about the names it does not know.
 */
export const markMissing = (
  graph: ResourceGraph,
  neededIds: ReadonlySet<string>,
  namesOf: (list: NameList) => ReadonlySet<string> | undefined,
): ResourceGraph => {
  const mark = (node: GraphNode): GraphNode => {
    if (!neededIds.has(node.id)) {
      return node.placeholder === "missing" ? { ...node, health: "unknown", placeholder: "reference" } : node;
    }

    const list = nameListOf(node);
    const names = list && namesOf(list);

    // There are no details to open.
    return names && !names.has(node.name)
      ? { ...node, health: "error", placeholder: "missing", selfLink: undefined }
      : node;
  };

  return { ...graph, nodes: new Map(graph.nodes.entries().map(([id, node]) => [id, mark(node)])) };
};
