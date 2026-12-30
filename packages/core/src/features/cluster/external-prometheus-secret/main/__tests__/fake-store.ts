/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ExtensionCredentialsBackend } from "../../../../extension-credentials/common/extension-credentials";

export interface FakeStore extends ExtensionCredentialsBackend {
  available: boolean;
}

/** A store of credentials in memory, for the tests that are not about the encryption. */
export const createFakeStore = (): FakeStore => {
  const owners = new Map<string, Map<string, string>>();

  const fake: FakeStore = {
    available: true,
    isAvailable: async () => fake.available,
    get: async (owner, key) => owners.get(owner)?.get(key),
    set: async (owner, key, value) => {
      if (!fake.available) {
        throw new Error("No secret store");
      }

      owners.set(owner, new Map(owners.get(owner)).set(key, value));
    },
    delete: async (owner, key) => void owners.get(owner)?.delete(key),
    keys: async (owner) => [...(owners.get(owner)?.keys() ?? [])],
    remove: async (owner) => void owners.delete(owner),
  };

  return fake;
};
