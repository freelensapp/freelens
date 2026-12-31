/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ExtensionCredentialsBackend } from "../../extension-credentials/common/extension-credentials";
import type { SecretResponse, SecretStatus } from "../common/secret-status";

export interface StoredSecret {
  /** What `bindingOf` made of the address that the secret was typed for. */
  binding: string;
  secret: string;
}

export interface AddressBoundSecretsDependencies {
  /** A store with a directory of its own, as the removal of a secret removes the whole file of its owner. */
  readonly store: ExtensionCredentialsBackend;
  /** The name of the secret in the file. */
  readonly key: string;
  /** The part of an address that a secret belongs to. Throws for an address that cannot have a secret. */
  bindingOf(address: string): string;
  /** Throws for a secret that cannot be used. The error must not quote it. */
  assertSecret(secret: unknown): asserts secret is string;
}

const isStoredSecret = (value: unknown): value is StoredSecret =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as StoredSecret).binding === "string" &&
  typeof (value as StoredSecret).secret === "string";

/**
 * One secret for each owner, such as a cluster, encrypted at rest.
 *
 * A secret is stored with the address it was typed for, and given only for that address, so a changed address does not
 * send it to another host.
 */
export class AddressBoundSecrets {
  constructor(private readonly dependencies: AddressBoundSecretsDependencies) {}

  isAvailable(): Promise<boolean> {
    return this.dependencies.store.isAvailable();
  }

  /** Whether the secret belongs to the address. An address that is not valid has none. */
  isFor({ binding }: StoredSecret, address: string): boolean {
    try {
      return this.dependencies.bindingOf(address) === binding;
    } catch {
      return false;
    }
  }

  /** The secret of the owner, whatever address it belongs to. */
  async read(owner: string): Promise<StoredSecret | undefined> {
    const value = await this.dependencies.store.get(owner, this.dependencies.key);

    if (value === undefined) {
      return undefined;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(value);
    } catch {
      // The error of the parser would quote the secret.
    }

    if (!isStoredSecret(parsed)) {
      throw new Error("The stored secret is damaged. Remove it and type it again.");
    }

    return parsed;
  }

  async get(owner: string, address: string): Promise<string | undefined> {
    const stored = await this.read(owner);

    return stored && this.isFor(stored, address) ? stored.secret : undefined;
  }

  async set(owner: string, address: string, secret: string): Promise<StoredSecret> {
    this.dependencies.assertSecret(secret);

    const stored: StoredSecret = { binding: this.dependencies.bindingOf(address), secret };

    await this.dependencies.store.set(owner, this.dependencies.key, JSON.stringify(stored));

    return stored;
  }

  /**
   * Stores a secret that is in clear text somewhere else, and reads it back. Once this resolves, the other copy can be
   * removed. It can be repeated when it was interrupted.
   */
  async moveIn(owner: string, address: string, secret: string): Promise<StoredSecret> {
    const stored = await this.set(owner, address, secret);

    if ((await this.get(owner, address)) !== secret) {
      throw new Error("The secret that was read back is not the one that was stored");
    }

    return stored;
  }

  async delete(owner: string): Promise<void> {
    // The whole file rather than the key, which works without a secret store too.
    await this.dependencies.store.remove(owner);
  }

  async getStatus(owner: string, address: string): Promise<SecretStatus> {
    const isAvailable = await this.isAvailable();

    return { isAvailable, isStored: isAvailable && (await this.get(owner, address)) !== undefined };
  }
}

/** Runs an operation that the renderer asked for. No error of the operation carries a secret. */
export const respondWithSecretStatus = async (operation: () => Promise<SecretStatus>): Promise<SecretResponse> => {
  try {
    return { status: "fulfilled", ...(await operation()) };
  } catch (error) {
    return { status: "rejected", message: error instanceof Error ? error.message : String(error) };
  }
};
