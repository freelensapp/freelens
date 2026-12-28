/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/** The kinds whose short name is not what the letters of the kind give, as `kubectl` calls them where it has a name. */
const shortKinds: Partial<Record<string, string>> = {
  Service: "SVC",
  StatefulSet: "STS",
  User: "USR",
  Group: "GRP",
};

/** The most letters that fit into a bead. */
const maxLetters = 4;

/**
 * The letters of a kind in a bead. Without a short name of its own, they are the capitals of `ConfigMap`, `CM`, or the start
 * of a kind of a single word, `SEC` of a Secret, as one letter would stand for several kinds.
 */
export const shortKindOf = (kind: string, shortName = shortKinds[kind]) => {
  if (shortName) return shortName.slice(0, maxLetters);

  const capitals = kind.replaceAll(/[^A-Z]/g, "");

  return capitals.length > 1 ? capitals.slice(0, 3) : kind.slice(0, 3).toUpperCase();
};
