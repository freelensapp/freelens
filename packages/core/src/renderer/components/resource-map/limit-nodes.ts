/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { healthRank } from "./health";

import type { Health } from "./types";

interface LimitedNode {
  readonly id: string;
  readonly health: Health;
}

interface Link {
  readonly source: string;
  readonly target: string;
}

/** An object with more connections than this is shared by others, rather than a part of one application. */
const mostOwn = 8;

/**
 * Chooses the nodes of a map that has room for only some of them. What is connected is shown or left out together, as
 * a node without its connections says nothing on a map, and the groups with the worst health come first.
 *
 * A shared Secret or a Gateway can connect a whole namespace, so a group that does not fit is divided at the objects
 * with the most connections. Such an object is then shown with each part of the group.
 *
 * The focused node is shown in any case, and what is around it comes first.
 */
export const limitNodes = <T extends LimitedNode>(
  nodes: readonly T[],
  links: Iterable<Link>,
  maxNodes: number,
  focusedId?: string,
): ReadonlySet<string> => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const neighbours = new Map<string, string[]>(nodes.map(({ id }) => [id, []]));

  for (const { source, target } of links) {
    if (!byId.has(source) || !byId.has(target)) continue;

    neighbours.get(source)?.push(target);
    neighbours.get(target)?.push(source);
  }

  const neighboursOf = (id: string) => neighbours.get(id) as string[];
  const rankOf = (id: string) => (id === focusedId ? Number.MAX_SAFE_INTEGER : healthRank((byId.get(id) as T).health));
  const byRank = (a: string, b: string) => rankOf(b) - rankOf(a) || a.localeCompare(b);
  const focused = focusedId !== undefined && byId.has(focusedId) ? [focusedId] : [];
  const shown = new Set(focused);
  /** The objects at which a group was divided. */
  const shared = new Set<string>();
  const sharedBy = (group: readonly string[]) =>
    new Set(group.flatMap(neighboursOf).filter((id) => shared.has(id) && !shown.has(id)));

  /** The connected groups of the nodes, each from its worst node on, with the most important group first. */
  const groupsOf = (ids: readonly string[]): string[][] => {
    const waiting = new Set(ids);
    const groups: { group: string[]; rank: number }[] = [];

    for (const first of [...ids].sort(byRank)) {
      if (!waiting.delete(first)) continue;

      const group = [first];

      for (const id of group) {
        for (const neighbour of neighboursOf(id)) if (waiting.delete(neighbour)) group.push(neighbour);
      }

      groups.push({ group, rank: Math.max(rankOf(first), ...[...sharedBy(group)].map(rankOf)) });
    }

    const isSingle = ({ group: [id, second] }: { group: string[] }) => !second && neighboursOf(id).length === 0;

    return groups
      .sort((a, b) => b.rank - a.rank || Number(isSingle(a)) - Number(isSingle(b)))
      .map(({ group }) => group);
  };

  const show = (group: readonly string[]) => {
    if (shown.size >= maxNodes) return;

    const needed = [...group, ...sharedBy(group)].filter((id) => !shown.has(id));

    if (shown.size + needed.length <= maxNodes) {
      for (const id of needed) shown.add(id);

      return;
    }

    const most = group.reduce((max, id) => Math.max(max, neighboursOf(id).length), 0);

    if (most <= mostOwn) return;

    const limit = Math.max(mostOwn, most / 2);
    const isShared = (id: string) => neighboursOf(id).length > limit;

    for (const id of group) if (isShared(id)) shared.add(id);
    for (const part of groupsOf(group.filter((id) => !isShared(id)))) show(part);
  };

  const groups = groupsOf(nodes.map(({ id }) => id));

  for (const group of groups) show(group);

  // A part of a group that cannot be divided is better than an empty map. The group of the focused node begins there.
  if (shown.size === focused.length) for (const id of groups[0]?.slice(0, maxNodes) ?? []) shown.add(id);

  return shown;
};
