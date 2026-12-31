/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ResourceGraph } from "./types";

/** Stands for the whole cluster among the namespaces that an object serves. */
const wholeCluster = "";

/**
 * The namespace that each object without one serves, when it is a single one: that of the claim of a volume, or that of
 * the account that a cluster binding names. It can serve it over others without a namespace, as a cluster role does over
 * its binding. What several namespaces share is not in the result, and neither is what concerns the whole cluster, as
 * the binding that makes a group its admins does.
 */
export const servedNamespacesOf = ({ nodes, edges }: ResourceGraph): ReadonlyMap<string, string> => {
  const [before, after] = [new Map<string, string[]>(), new Map<string, string[]>()];
  const namespaceOf = (id: string) => nodes.get(id)?.namespace;
  const connect = (ways: Map<string, string[]>, from: string, to: string) => {
    const others = ways.get(from);

    if (others) others.push(to);
    else ways.set(from, [to]);
  };

  for (const { source, target } of edges) {
    if (namespaceOf(target) === undefined) connect(before, target, source);
    if (namespaceOf(source) === undefined) connect(after, source, target);
  }

  const known = { before: new Map<string, Set<string>>(), all: new Map<string, Set<string>>() };

  /** The namespaces of what leads to an object. */
  const namespacesBefore = (id: string): ReadonlySet<string> => {
    const visited = known.before.get(id);

    if (visited) return visited;

    const namespaces = new Set<string>();

    // Before the others are visited, as a circle of them can lead back here.
    known.before.set(id, namespaces);

    for (const other of before.get(id) ?? []) {
      const namespace = namespaceOf(other);
      const served = namespace === undefined ? namespacesBefore(other) : [namespace];

      for (const each of served) namespaces.add(each);

      // A group that a binding names does not say what the binding is for, but the binding of a group alone does.
      if (namespace === undefined && namespacesBefore(other).size === 0 && before.has(other)) {
        namespaces.add(wholeCluster);
      }
    }

    return namespaces;
  };

  /** The namespaces of what leads to an object, or else of what it leads to, such as the bindings of a group. */
  const namespacesOf = (id: string): ReadonlySet<string> => {
    const visited = known.all.get(id);

    if (visited) return visited;

    const namespaces = new Set(namespacesBefore(id));

    known.all.set(id, namespaces);

    if (namespaces.size > 0) return namespaces;

    for (const other of after.get(id) ?? []) {
      const namespace = namespaceOf(other);
      const served = namespace === undefined ? namespacesOf(other) : [namespace];

      for (const each of served) namespaces.add(each);
    }

    if (namespaces.size === 0) namespaces.add(wholeCluster);

    return namespaces;
  };

  return new Map(
    [...nodes.values()].flatMap(({ id, namespace }): [string, string][] => {
      const [first, ...others] = namespace === undefined ? namespacesOf(id) : [];

      return first && others.length === 0 ? [[id, first]] : [];
    }),
  );
};
