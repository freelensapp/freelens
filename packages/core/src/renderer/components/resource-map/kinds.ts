/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";
import { addToLanes, defaultLanes } from "./lanes";

import type { ResourceMapLane, ResourceMapLanePlace } from "./lanes";
import type {
  ResourceMapExpectationReader,
  ResourceMapExpectations,
  ResourceMapKindRef,
  ResourceMapRelated,
  ResourceMapRelation,
  ResourceMapScope,
  ResourceMapScopeReader,
  ResourceMapStatus,
  ResourceMapStatusReader,
  ResourceMapTextReader,
} from "./types";

/** A kind on a map, and what the map cannot know about a custom resource by itself. */
export interface ResourceMapKind extends ResourceMapKindRef {
  /**
   * Shows only the objects that are connected with those of another kind on the map, as the workloads behind a Service
   * are. A function decides for each object, as for one in no namespace, which nothing may lead to and which concerns
   * the whole cluster more than the namespaces that are selected.
   */
  readonly onlyConnected?: boolean | ((object: any, scope: ResourceMapScope) => boolean);
  /**
   * The letters of the beads, such as `HR` of a HelmRelease, for a kind whose own ones are not known or are those of
   * another kind. More than four do not fit and are cut off. By default they are made from the capitals of the kind.
   */
  readonly shortName?: string;
  /** The column of the cards. Without it, the relations decide. */
  readonly lane?: ResourceMapLanePlace;
  /**
   * What an object is connected with. An object it names is drawn only when its kind is on the map, and as not found
   * when it does not exist. A ConfigMap or a Secret is drawn by its name alone: the map never loads them.
   */
  readonly relate?: (object: any) => readonly ResourceMapRelated[];
  /** The status of an object. By default its `Ready` condition. */
  readonly statusOf?: (object: any) => ResourceMapStatus;
  /**
   * The status of an object in at most five characters, such as `1/3`, which a bead shows next to it. A bead shows
   * only the color of the health otherwise, so return nothing when that says enough. A mark that something is missing
   * takes its place.
   */
  readonly shortStatusOf?: (object: any) => string | undefined;
  /**
   * What an object is, in a word or two, such as its version or its size. A card shows it as far as there is room next
   * to the name, and only when it has nothing more important to say there, such as `no Service`.
   */
  readonly detailOf?: (object: any) => string | undefined;
  /**
   * What an object should be connected with. The map marks it when nothing is there. It depends on the object, as a
   * route that only redirects needs no Service.
   */
  readonly expects?: (object: any) => ResourceMapExpectations;
}

export interface MapContent {
  readonly mainKinds: readonly ResourceMapKindRef[];
  readonly connectedKinds: readonly ResourceMapKindRef[];
  /** Which objects of the connected kinds are shown without a connection too. */
  readonly scopes: readonly ResourceMapScopeReader[];
  readonly lanes: readonly ResourceMapLane[];
  readonly relations: readonly ResourceMapRelation[];
  readonly statuses: readonly ResourceMapStatusReader[];
  readonly shortStatuses: readonly ResourceMapTextReader[];
  readonly details: readonly ResourceMapTextReader[];
  readonly expectations: readonly ResourceMapExpectationReader[];
  /** The short names that the entries give, by the key of the kind. */
  readonly shortNames: ReadonlyMap<string, string>;
  /** Changes with what is on the map, and not with the functions, which can be new with every render. */
  readonly key: string;
}

/**
 * Takes the entries of the kinds apart. A kind can have several, as extensions add to those of the host, and its
 * objects are all shown when one of them asks for it.
 */
export const contentOf = (
  entries: readonly ResourceMapKind[],
  {
    lanes = defaultLanes,
    onError,
  }: { lanes?: readonly ResourceMapLane[]; onError: (reader: string, error: unknown) => void },
): MapContent => {
  /** An object that cannot be read costs what is said about that object, and not the whole map. */
  const guard =
    <Result, Rest extends unknown[]>(name: string, read: (object: any, ...rest: Rest) => Result, fallback: Result) =>
    (object: any, ...rest: Rest) => {
      try {
        return read(object, ...rest);
      } catch (error) {
        onError(name, error);

        return fallback;
      }
    };

  const textsOf = (name: "shortStatusOf" | "detailOf"): ResourceMapTextReader[] =>
    entries.flatMap(({ kind, apiVersion, [name]: read }) =>
      read ? [{ kind, apiVersion, textOf: guard(`"${name}" of ${kind}`, read, undefined) }] : [],
    );

  return {
    mainKinds: entries.filter(({ onlyConnected }) => !onlyConnected),
    connectedKinds: entries.filter(({ onlyConnected }) => onlyConnected),
    scopes: entries.flatMap(({ kind, apiVersion, onlyConnected }) =>
      typeof onlyConnected === "function"
        ? [{ kind, apiVersion, isOnlyConnected: guard(`"onlyConnected" of ${kind}`, onlyConnected, true) }]
        : [],
    ),
    lanes: addToLanes(lanes, entries),
    // The first entry of a kind wins, as the last one of a key does in a Map.
    shortNames: new Map(
      entries
        .flatMap((entry): [string, string][] => (entry.shortName ? [[kindKeyOf(entry), entry.shortName]] : []))
        .reverse(),
    ),
    relations: entries.flatMap(({ kind, apiVersion, relate }) =>
      relate ? [{ kind, apiVersion, relate: guard(`"relate" of ${kind}`, relate, []) }] : [],
    ),
    statuses: entries.flatMap(({ kind, apiVersion, statusOf }) =>
      statusOf ? [{ kind, apiVersion, statusOf: guard(`"statusOf" of ${kind}`, statusOf, { health: "unknown" }) }] : [],
    ),
    shortStatuses: textsOf("shortStatusOf"),
    details: textsOf("detailOf"),
    expectations: entries.flatMap(({ kind, apiVersion, expects }) =>
      expects ? [{ kind, apiVersion, expects: guard(`"expects" of ${kind}`, expects, {}) }] : [],
    ),
    key: JSON.stringify([
      lanes,
      ...entries.map((entry) => [
        kindKeyOf(entry),
        {
          ...entry,
          onlyConnected: Boolean(entry.onlyConnected),
          relate: !entry.relate,
          statusOf: !entry.statusOf,
          shortStatusOf: !entry.shortStatusOf,
          detailOf: !entry.detailOf,
          expects: !entry.expects,
        },
      ]),
    ]),
  };
};
