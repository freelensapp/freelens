/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import userPreferenceDescriptorsInjectable from "./preference-descriptors.injectable";

import type { PreferenceDescriptors } from "./preference-descriptors.injectable";

describe("the preference to fetch metrics", () => {
  let descriptor: PreferenceDescriptors["fetchMetrics"];

  beforeEach(() => {
    descriptor = getDiForUnitTesting().inject(userPreferenceDescriptorsInjectable).fetchMetrics;
  });

  it("is on by default, and then not stored", () => {
    expect(descriptor.fromStore(undefined)).toBe(true);
    expect(descriptor.toStore(true)).toBeUndefined();
  });

  it("stays off across a restart", () => {
    expect(descriptor.fromStore(descriptor.toStore(false))).toBe(false);
  });
});
