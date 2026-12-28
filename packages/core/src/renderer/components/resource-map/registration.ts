/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";
import { readerNames } from "./kind-readers";

import type { ResourceMapKind } from "./source";
import type { ResourceMapKindRef } from "./types";

/** A section of the sidebar with a resource map. */
export type ResourceMapSection = "workloads" | "network" | "storage" | "access-control";

const sections: readonly ResourceMapSection[] = ["workloads", "network", "storage", "access-control"];

/** A `resourceMaps` registration: the kinds that an extension adds to the resource maps of the application. */
export interface ResourceMapRegistration {
  /** The sections whose maps get the kinds. */
  readonly maps: readonly ResourceMapSection[];
  /**
   * The kinds to add. For a kind that a map has already, the functions of the entry are added to those of the others,
   * and its `lane` is one more column besides the one of the application. `onlyConnected` and `shortName` have no
   * effect: the application decides which objects of the kind are shown, and how.
   */
  readonly kinds: readonly ResourceMapKind[];
}

type Fields<T> = Partial<Record<keyof T, unknown>>;

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isKindRef = (value: unknown): value is ResourceMapKindRef => {
  if (!isObject(value)) return false;

  const { kind, apiVersion } = value as Fields<ResourceMapKindRef>;

  return typeof kind === "string" && kind !== "" && typeof apiVersion === "string" && apiVersion !== "";
};

const checkKind = (entry: unknown, index: number) => {
  if (!isKindRef(entry)) throw new Error(`kinds[${index}] has no "kind" or no "apiVersion"`);

  const fields: Fields<ResourceMapKind> = entry;
  const name = `kinds[${index}] (${entry.kind})`;

  for (const reader of readerNames) {
    const value = fields[reader];

    if (value === undefined || typeof value === "function") continue;
    if (reader === "onlyConnected" && typeof value === "boolean") continue;

    throw new Error(`"${reader}" of ${name} is not a function`);
  }

  if (fields.shortName !== undefined && typeof fields.shortName !== "string") {
    throw new Error(`"shortName" of ${name} is not a text`);
  }

  if (fields.lane !== undefined) {
    const [place, ...others] = isObject(fields.lane) ? Object.entries(fields.lane) : [];

    if (!place || others.length > 0 || !["with", "before", "after"].includes(place[0]) || !isKindRef(place[1])) {
      throw new Error(`"lane" of ${name} is not one of "with", "before" and "after" with a kind`);
    }
  }
};

/** Checks a `resourceMaps` registration, and throws with the reason when it is not one. */
export function checkResourceMapRegistration(registration: unknown): asserts registration is ResourceMapRegistration {
  if (!isObject(registration)) throw new Error("it is not a registration object");

  const { maps, kinds } = registration as Fields<ResourceMapRegistration>;

  if (!Array.isArray(maps)) throw new Error('"maps" is not an array');
  if (!Array.isArray(kinds)) throw new Error('"kinds" is not an array');

  const unknown = maps.find((map) => !sections.includes(map));

  if (unknown !== undefined) {
    throw new Error(`there is no map ${JSON.stringify(unknown)}, only ${sections.map((map) => `"${map}"`).join(", ")}`);
  }

  kinds.forEach(checkKind);
}

/**
 * The kinds of a map of the application with those of the extensions. The application decides how its own kinds are
 * shown, so only the functions that say something about their objects are added to those, and the columns that some of
 * the objects go to.
 */
export const withRegisteredKinds = (
  own: readonly ResourceMapKind[],
  registered: readonly ResourceMapKind[],
): readonly ResourceMapKind[] => {
  const ownKinds = new Map(own.map((entry) => [kindKeyOf(entry), entry]));

  return [
    ...own,
    ...registered.map((entry) => {
      const ownKind = ownKinds.get(kindKeyOf(entry));

      if (!ownKind) return entry;

      const { shortName, ...rest } = entry;

      return { ...rest, onlyConnected: ownKind.onlyConnected };
    }),
  ];
};
