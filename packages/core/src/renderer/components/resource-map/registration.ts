/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { ResourceMapKind } from "./kinds";

/** The maps of the host, by the section of the sidebar they are in. */
export const resourceMapSections = ["workloads", "network", "storage", "access-control"] as const;

export type ResourceMapSection = (typeof resourceMapSections)[number];

/** A `resourceMaps` registration: what an extension adds to the maps of the host. */
export interface ResourceMapRegistration {
  readonly maps: readonly ResourceMapSection[];
  /** The kinds to add. For a kind that a map has already, its `relate`, `statusOf` and `expects` are added. */
  readonly kinds: readonly ResourceMapKind[];
}

/** The kinds of a map of the host with those of the extensions. The host decides how its own ones are shown. */
export const withRegisteredKinds = (
  own: readonly ResourceMapKind[],
  added: readonly ResourceMapKind[],
): readonly ResourceMapKind[] => {
  const ownKinds = new Map(own.map((entry) => [kindKeyOf(entry), entry]));

  return [
    ...own,
    ...added.map((entry) => {
      const { onlyConnected, shortName } = ownKinds.get(kindKeyOf(entry)) ?? entry;

      return { ...entry, onlyConnected, shortName };
    }),
  ];
};
