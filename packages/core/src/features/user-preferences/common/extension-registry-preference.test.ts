/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import userPreferenceDescriptorsInjectable from "./preference-descriptors.injectable";

import type { PreferenceDescriptors } from "./preference-descriptors.injectable";
import type { StoredExtensionRegistry } from "./preferences-helpers";

describe("the extension registry preference", () => {
  let descriptor: PreferenceDescriptors["extensionRegistryUrl"];

  beforeEach(() => {
    descriptor = getDiForUnitTesting().inject(userPreferenceDescriptorsInjectable).extensionRegistryUrl;
  });

  it("is the default registry when nothing is stored", () => {
    expect(descriptor.fromStore(undefined)).toEqual({ location: "default" });
  });

  it("keeps a custom URL across a restart", () => {
    const value = { location: "custom", customUrl: "https://registry.example.com" } as const;

    expect(descriptor.fromStore(descriptor.toStore(value))).toEqual(value);
  });

  it("stores nothing for the default registry", () => {
    expect(descriptor.toStore({ location: "default" })).toBeUndefined();
  });

  it.each<[string, StoredExtensionRegistry]>([
    ["a custom location with an empty URL", { location: "custom", customUrl: "" }],
    ["a custom location with a blank URL", { location: "custom", customUrl: "  " }],
    // A URL typed while the custom location was chosen stayed after the default was chosen again.
    ["the default location with a URL left beside it", { location: "default", customUrl: "https://x" } as never],
    ["the removed npmrc location", { location: "npmrc" }],
  ])("is the default registry for %s", (_, stored) => {
    expect(descriptor.fromStore(stored)).toEqual({ location: "default" });
  });
});
