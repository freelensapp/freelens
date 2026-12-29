/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";
import { nodeId, refOf } from "./object-ref";

import type { Gap, GraphEdge, GraphInput, GraphNode, ResourceMapExpected, ResourceMapObjectRef } from "./types";

export type Side = "before" | "after";

/** The objects that others name, on a side of them, and that are in a namespace the map does not show. */
export type OutOfSight = ReadonlyMap<string, Partial<Record<Side, ResourceMapObjectRef>>>;

interface GapsParams {
  readonly input: GraphInput;
  readonly nodes: ReadonlyMap<string, GraphNode>;
  readonly edges: Iterable<GraphEdge>;
  readonly outOfSight: OutOfSight;
}

/**
 * The sides of the objects on which nothing is connected although something should be. The map says so only about what
 * it can see: it has to know all the objects that could be there.
 */
export const gapsOf = ({ input, nodes, edges, outOfSight }: GapsParams): ReadonlyMap<string, GraphNode["gaps"]> => {
  const { objects, readers, isListed, isComplete = isListed, hiddenKinds, namespaces } = input;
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

      if (!hiddenKinds?.has(kindKey)) kinds.add(kindKey);
      else for (const further of next[side].get(other) ?? []) ways.add(further);
    }

    return kinds;
  };

  const gapOn = (side: Side, wanted: ResourceMapExpected | undefined, id: string): Gap | undefined => {
    const named = outOfSight.get(id)?.[side];

    if (!wanted && !named) return undefined;

    const kinds = connectedKindsOf(side, id);

    if (wanted ? wanted.kinds.some((kind) => kinds.has(kindKeyOf(kind))) : kinds.size > 0) return undefined;

    if (named) {
      const { kind, name, namespace } = named;

      return {
        text: `${kind} in ${namespace}`,
        detail: `The ${kind} ${name} is in the namespace ${namespace}, which the map does not show`,
        isSuspicious: false,
      };
    }

    if (!wanted?.kinds.every((kind) => isComplete(kindKeyOf(kind)))) return undefined;

    const text = `no ${wanted.what}`;

    if (wanted.isInAnyNamespace && namespaces) {
      return {
        text: `${text} here`,
        detail: `There is ${text} in the namespaces that the map shows, but it can be in another one`,
        isSuspicious: false,
      };
    }

    return {
      text,
      detail: side === "after" ? `It leads to ${text}` : `There is ${text} that leads to it`,
      isSuspicious: true,
    };
  };

  return new Map(
    objects.flatMap((object): [string, GraphNode["gaps"]][] => {
      const id = nodeId(refOf(object));
      const expected = readers?.expectsOf?.(object);
      const [before, after] = [gapOn("before", expected?.before, id), gapOn("after", expected?.after, id)];

      return before || after ? [[id, { before, after }]] : [];
    }),
  );
};

/** An object that others name and that does not exist, or one without a connection that it should have. */
export const isToCheck = ({ placeholder, gaps }: GraphNode) =>
  placeholder === "missing" || Boolean(gaps?.before?.isSuspicious || gaps?.after?.isSuspicious);
