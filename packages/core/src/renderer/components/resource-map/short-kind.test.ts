/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { defaultLanes } from "./lanes";
import { shortKindOf } from "./short-kind";

describe("the letters of a kind", () => {
  it("are those that kubectl uses, or are made from the kind", () => {
    expect(
      ["Service", "Secret", "StatefulSet", "ConfigMap", "Pod", "CustomResourceDefinition"].map(shortKindOf),
    ).toEqual(["SVC", "SEC", "STS", "CM", "POD", "CRD"]);
  });

  it("tell the built-in kinds of the maps apart", () => {
    const kinds = defaultLanes.flatMap((lane) => lane.kinds.map(({ kind }) => kind));

    expect(new Set(kinds.map(shortKindOf)).size).toBe(kinds.length);
  });
});
