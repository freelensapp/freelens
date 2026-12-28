/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { GraphView, ViewNode } from "./select-view";
import type { ResourceMapKindRef } from "./types";

/** A column of the cards. */
export interface ResourceMapLane {
  /** The heading of the column. The kinds that are in it by default. */
  readonly title?: string;
  /**
   * The kinds that belong to the column, in any version of their group. A kind can be in several, and its objects are
   * then right before what they point to, or else right after what points to them: a ConfigMap can be what a release
   * takes its values from, and what a workload of the release uses.
   */
  readonly kinds: readonly ResourceMapKindRef[];
}

/** The columns of the built-in kinds, along the way of a request to the pods and on to what the pods use and may do. */
export const defaultLanes: readonly ResourceMapLane[] = [
  { kinds: [{ kind: "Ingress", apiVersion: "networking.k8s.io/v1" }] },
  { kinds: [{ kind: "Service", apiVersion: "v1" }] },
  {
    kinds: [
      { kind: "Deployment", apiVersion: "apps/v1" },
      { kind: "StatefulSet", apiVersion: "apps/v1" },
      { kind: "DaemonSet", apiVersion: "apps/v1" },
      { kind: "ReplicationController", apiVersion: "v1" },
      { kind: "CronJob", apiVersion: "batch/v1" },
    ],
  },
  {
    kinds: [
      { kind: "ReplicaSet", apiVersion: "apps/v1" },
      { kind: "Job", apiVersion: "batch/v1" },
    ],
  },
  { kinds: [{ kind: "Pod", apiVersion: "v1" }] },
  {
    kinds: [
      { kind: "ConfigMap", apiVersion: "v1" },
      { kind: "Secret", apiVersion: "v1" },
      { kind: "PersistentVolumeClaim", apiVersion: "v1" },
    ],
  },
  { kinds: [{ kind: "PersistentVolume", apiVersion: "v1" }] },
  { kinds: [{ kind: "StorageClass", apiVersion: "storage.k8s.io/v1" }] },
  {
    kinds: [
      { kind: "ServiceAccount", apiVersion: "v1" },
      { kind: "User", apiVersion: "rbac.authorization.k8s.io/v1" },
      { kind: "Group", apiVersion: "rbac.authorization.k8s.io/v1" },
    ],
  },
  {
    kinds: [
      { kind: "RoleBinding", apiVersion: "rbac.authorization.k8s.io/v1" },
      { kind: "ClusterRoleBinding", apiVersion: "rbac.authorization.k8s.io/v1" },
    ],
  },
  {
    kinds: [
      { kind: "Role", apiVersion: "rbac.authorization.k8s.io/v1" },
      { kind: "ClusterRole", apiVersion: "rbac.authorization.k8s.io/v1" },
    ],
  },
];

/** Where the column of a kind is: that of another kind, or one of its own next to it. */
export type ResourceMapLanePlace =
  | { readonly with: ResourceMapKindRef }
  | { readonly before: ResourceMapKindRef }
  | { readonly after: ResourceMapKindRef };

const sideAndKindOf = (place: ResourceMapLanePlace) => {
  if ("with" in place) return ["with", place.with] as const;

  return "before" in place ? (["before", place.before] as const) : (["after", place.after] as const);
};

/**
 * Adds kinds to lanes. The kinds with the same place share a lane, and a place can name another added kind. A kind that
 * is in a lane already stays there, and one whose place names a kind in no lane is left to its relations.
 */
export const addToLanes = (
  lanes: readonly ResourceMapLane[],
  added: readonly (ResourceMapKindRef & { readonly lane?: ResourceMapLanePlace })[],
): readonly ResourceMapLane[] => {
  const result = lanes.map((lane) => ({ ...lane, kinds: [...lane.kinds] }));
  const laneOf = (ref: ResourceMapKindRef) =>
    result.findIndex((lane) => lane.kinds.some((other) => kindKeyOf(other) === kindKeyOf(ref)));
  const made = new Map<string, (typeof result)[number]>();
  let waiting = added.filter(({ lane }) => lane);

  // A place can name a kind that is added after it, so the rest is tried again for as long as one finds its place.
  for (let left = -1; left !== waiting.length; ) {
    left = waiting.length;
    waiting = waiting.filter(({ kind, apiVersion, lane }) => {
      if (!lane || laneOf({ kind, apiVersion }) >= 0) return false;

      const [side, next] = sideAndKindOf(lane);
      const index = laneOf(next);

      if (index < 0) return true;

      const key = `${side} ${kindKeyOf(next)}`;
      const existing = side === "with" ? result[index] : made.get(key);

      if (existing) {
        existing.kinds.push({ kind, apiVersion });
      } else {
        const created = { kinds: [{ kind, apiVersion }] };

        made.set(key, created);
        result.splice(side === "before" ? index : index + 1, 0, created);
      }

      return false;
    });
  }

  return result;
};

export interface PlacedLanes {
  readonly titles: readonly string[];
  readonly laneOf: (node: ViewNode) => number;
}

/** The lane of each node whose kind is in one or more. */
const chooseLanes = (view: GraphView, lanes: readonly ResourceMapLane[]): ReadonlyMap<string, number> => {
  const listed = Map.groupBy(
    lanes.flatMap((lane, index) => lane.kinds.map((ref) => ({ kindKey: kindKeyOf(ref), index }))),
    ({ kindKey }) => kindKey,
  );
  const chosen = new Map<string, number>();
  const undecided = new Map<string, { choices: number[]; before: number; after: number }>();

  for (const node of view.nodes) {
    const choices = listed.get(kindKeyOf(node))?.map(({ index }) => index) ?? [];

    if (choices.length === 1) chosen.set(node.id, choices[0]);
    if (choices.length > 1) undecided.set(node.id, { choices, before: Number.POSITIVE_INFINITY, after: -1 });
  }

  if (undecided.size === 0) return chosen;

  for (const { source, target } of view.edges) {
    const [from, to] = [undecided.get(source), undecided.get(target)];

    if (from) from.before = Math.min(from.before, chosen.get(target) ?? from.before);
    if (to) to.after = Math.max(to.after, chosen.get(source) ?? to.after);
  }

  for (const [id, { choices, before, after }] of undecided) {
    const lane = Number.isFinite(before)
      ? choices.findLast((index) => index < before)
      : choices.find((index) => index > after);

    chosen.set(id, lane ?? choices[0]);
  }

  return chosen;
};

/**
 * The columns a view needs. A lane without a node anywhere on the map is left out, so a lane is the same column in
 * every part of the map. A kind that is in no lane, such as a custom resource, gets a column of its own, left of the
 * lanes it points to and right of those that point to it, rather than one among kinds it was not allowed with.
 */
export const placeLanes = (view: GraphView, lanes: readonly ResourceMapLane[]): PlacedLanes => {
  const chosen = chooseLanes(view, lanes);
  const keyOf = new Map<string, string | number>();
  const kinds = new Map<string | number, Set<string>>();

  for (const node of view.nodes) {
    if (node.type === "namespace") continue;

    const key = chosen.get(node.id) ?? kindKeyOf(node);

    keyOf.set(node.id, key);
    kinds.set(key, (kinds.get(key) ?? new Set()).add(node.kind));
  }

  const targets = new Map<string | number, Set<string | number>>([...kinds.keys()].map((key) => [key, new Set()]));
  const present = [...kinds.keys()].filter((key) => typeof key === "number").sort((a, b) => a - b);

  // The given order holds between the lanes, whatever their objects point to.
  present.slice(1).forEach((lane, index) => targets.get(present[index])?.add(lane));

  for (const { source, target } of view.edges) {
    const [from, to] = [keyOf.get(source), keyOf.get(target)];

    if (from === undefined || to === undefined || from === to) continue;
    if (typeof from === "string" || typeof to === "string") targets.get(from)?.add(to);
  }

  const distances = new Map<string | number, number>();
  const visiting = new Set<string | number>();
  // The longest way to a column without targets. A column being visited closes a circle, which is cut there.
  const distanceOf = (key: string | number): number => {
    const known = distances.get(key);

    if (known !== undefined) return known;
    if (visiting.has(key)) return -1;

    visiting.add(key);

    const distance = Math.max(0, ...[...(targets.get(key) ?? [])].map((target) => distanceOf(target) + 1));

    visiting.delete(key);
    distances.set(key, distance);

    return distance;
  };

  // The lanes first, as a circle is cut where it is entered and must not turn their order around.
  for (const key of [...present, ...[...kinds.keys()].filter((key) => typeof key === "string").sort()]) distanceOf(key);

  const columns = [...Map.groupBy(kinds.keys(), (key) => `${distances.get(key)} ${typeof key}`).values()].sort(
    ([a], [b]) =>
      (distances.get(b) as number) - (distances.get(a) as number) ||
      (typeof a === "string" ? 0 : 1) - (typeof b === "string" ? 0 : 1),
  );
  const columnOf = new Map(columns.flatMap((keys, column) => keys.map((key) => [key, column] as const)));

  return {
    titles: columns.map(
      ([first, ...rest]) =>
        (typeof first === "number" && lanes[first].title) ||
        [first, ...rest]
          .flatMap((key) => [...(kinds.get(key) as Set<string>)])
          .sort()
          .join(", "),
    ),
    laneOf: (node) => columnOf.get(keyOf.get(node.id) ?? kindKeyOf(node)) ?? 0,
  };
};
