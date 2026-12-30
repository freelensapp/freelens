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

/** A column with the kinds that have it besides their own one. */
export interface ExtendedLane extends ResourceMapLane {
  /** The kinds that are in another lane by default, and here when an arrow would point back there. */
  readonly extraKinds?: readonly ResourceMapKindRef[];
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

/** Where a column of a kind is: that of another kind, or one of its own next to it. */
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
 * is in a lane already keeps it, and gets the new one besides it. A place next to a kind in several lanes is next to
 * the first one it had, so it does not depend on what else is added. One that names a kind in no lane adds nothing.
 */
export const addToLanes = (
  lanes: readonly ResourceMapLane[],
  added: readonly (ResourceMapKindRef & { readonly lane?: ResourceMapLanePlace })[],
): readonly ExtendedLane[] => {
  const result: { title?: string; kinds: ResourceMapKindRef[]; extraKinds?: ResourceMapKindRef[] }[] = lanes.map(
    ({ title, kinds }) => ({ title, kinds: [...kinds] }),
  );
  const has = (kinds: readonly ResourceMapKindRef[] | undefined, ref: ResourceMapKindRef) =>
    kinds?.some((other) => kindKeyOf(other) === kindKeyOf(ref)) ?? false;
  const laneOf = (ref: ResourceMapKindRef) => result.findIndex((lane) => has(lane.kinds, ref));
  const made = new Map<string, (typeof result)[number]>();
  let waiting = added.filter(({ lane }) => lane);

  // A place can name a kind that is added after it, so the rest is tried again for as long as one finds its place.
  for (let left = -1; left !== waiting.length; ) {
    left = waiting.length;
    waiting = waiting.filter(({ kind, apiVersion, lane }) => {
      if (!lane) return false;

      const [side, next] = sideAndKindOf(lane);
      const index = laneOf(next);

      if (index < 0) return true;

      const key = `${side} ${kindKeyOf(next)}`;
      const ref = { kind, apiVersion };
      const isFirst = laneOf(ref) < 0;
      let place = side === "with" ? result[index] : made.get(key);

      if (!place) {
        place = { kinds: [] };
        made.set(key, place);
        result.splice(side === "before" ? index : index + 1, 0, place);
      }

      if (isFirst) place.kinds.push(ref);
      else if (!has(place.kinds, ref) && !has(place.extraKinds, ref)) (place.extraKinds ??= []).push(ref);

      return false;
    });
  }

  return result;
};

export interface PlacedLanes {
  readonly titles: readonly string[];
  readonly laneOf: (node: ViewNode) => number;
  /** The one column of a kind on the view, for its frame: the first one of the kind when an object is in it. */
  readonly laneOfKind: ReadonlyMap<string, number>;
}

interface Choice {
  /** The lanes that the kind is in by default, from left to right. */
  readonly own: readonly number[];
  /** Those and the ones it got besides them, from left to right. */
  readonly all: readonly number[];
  /** The leftmost lane of what the node points to, and the rightmost one of what points to it. */
  before: number;
  after: number;
}

/**
 * The lane of each node whose kind is in one or more. It is one of the default lanes of the kind, unless an arrow to or
 * from the node would point back there. Without a connection, it is the first one.
 */
const chooseLanes = (view: GraphView, lanes: readonly ExtendedLane[]): ReadonlyMap<string, number> => {
  const indexesByKind = (kindsOf: (lane: ExtendedLane) => readonly ResourceMapKindRef[]) => {
    const indexes = new Map<string, number[]>();

    lanes.forEach((lane, index) => {
      for (const key of new Set(kindsOf(lane).map(kindKeyOf))) indexes.set(key, [...(indexes.get(key) ?? []), index]);
    });

    return indexes;
  };
  const own = indexesByKind(({ kinds }) => kinds);
  const all = indexesByKind(({ kinds, extraKinds = [] }) => [...kinds, ...extraKinds]);
  const chosen = new Map<string, number>();
  const undecided = new Map<string, Choice>();

  for (const node of view.nodes) {
    const key = kindKeyOf(node);
    const choices = { own: own.get(key) ?? [], all: all.get(key) ?? [] };

    if (choices.all.length === 1) chosen.set(node.id, choices.all[0]);
    if (choices.all.length > 1) undecided.set(node.id, { ...choices, before: Number.POSITIVE_INFINITY, after: -1 });
  }

  if (undecided.size === 0) return chosen;

  /** Another undecided node counts as in its first lane, so that the order of the nodes does not matter. */
  const laneOf = (id: string) => chosen.get(id) ?? undecided.get(id)?.own[0];

  for (const { source, target } of view.edges) {
    const [from, to] = [undecided.get(source), undecided.get(target)];

    if (from) from.before = Math.min(from.before, laneOf(target) ?? from.before);
    if (to) to.after = Math.max(to.after, laneOf(source) ?? to.after);
  }

  const decided = [...undecided].map(([id, { own, all, before, after }]) => {
    /** Right before what the node points to, or else right after what points to it. */
    const nearest = (indexes: readonly number[]) =>
      (Number.isFinite(before) ? indexes.findLast((index) => index < before) : undefined) ??
      (after >= 0 ? indexes.find((index) => index > after) : undefined);

    return [id, nearest(own.filter((index) => index > after && index < before)) ?? nearest(all) ?? own[0]] as const;
  });

  return new Map([...chosen, ...decided]);
};

/**
 * The columns a view needs. A lane without a node anywhere on the map is left out, so a lane is the same column in
 * every part of the map. A kind that is in no lane, such as a custom resource, gets a column of its own, left of the
 * lanes it points to and right of those that point to it, rather than one among kinds it was not allowed with.
 */
export const placeLanes = (view: GraphView, lanes: readonly ExtendedLane[]): PlacedLanes => {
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
  const laneOf = (node: ViewNode) => columnOf.get(keyOf.get(node.id) ?? kindKeyOf(node)) ?? 0;
  const isInOwnLane = (node: ViewNode) => {
    const lane = chosen.get(node.id);

    return lane === undefined || lanes[lane].kinds.some((ref) => kindKeyOf(ref) === kindKeyOf(node));
  };
  // The last node of a kind decides: the leftmost one in a lane that the kind is in by default, if there is any.
  const byPrecedence = [...view.nodes].sort(
    (a, b) => Number(isInOwnLane(a)) - Number(isInOwnLane(b)) || laneOf(b) - laneOf(a),
  );

  return {
    titles: columns.map(
      ([first, ...rest]) =>
        (typeof first === "number" && lanes[first].title) ||
        [first, ...rest]
          .flatMap((key) => [...(kinds.get(key) as Set<string>)])
          .sort()
          .join(", "),
    ),
    laneOf,
    laneOfKind: new Map(byPrecedence.map((node) => [node.kind, laneOf(node)])),
  };
};
