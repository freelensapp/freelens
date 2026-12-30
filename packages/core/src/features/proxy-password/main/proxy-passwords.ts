/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observable, runInAction } from "mobx";
import { passwordOfProxyUrl, withProxyPassword } from "../common/proxy-url";

import type { SecretStatus } from "../../address-bound-secrets/common/secret-status";
import type { AddressBoundSecrets, StoredSecret } from "../../address-bound-secrets/main/address-bound-secrets";
import type { ProxyOwner } from "../common/channel";

const nameOf = (owner: ProxyOwner) => (owner.kind === "application" ? "application" : `cluster-${owner.clusterId}`);

/**
 * The passwords of the HTTP proxies, encrypted at rest.
 *
 * What uses a proxy reads its URL synchronously, while the storage is asynchronous. So main reads the passwords before
 * anything can use a proxy, and keeps them in memory, where every change of the storage goes as well.
 */
export class ProxyPasswords {
  private readonly passwords = observable.map<string, StoredSecret>({}, { deep: false });

  constructor(private readonly secrets: AddressBoundSecrets) {}

  isAvailable(): Promise<boolean> {
    return this.secrets.isAvailable();
  }

  async load(owner: ProxyOwner): Promise<void> {
    this.keep(owner, await this.secrets.read(nameOf(owner)));
  }

  /**
   * The URL to give to what uses the proxy, with the password in it. A password that could not be moved out of the
   * settings is in the URL already.
   */
  complete(owner: ProxyOwner, url: string): string {
    const stored = this.passwords.get(nameOf(owner));

    return stored && !passwordOfProxyUrl(url) && this.secrets.isFor(stored, url)
      ? withProxyPassword(url, stored.secret)
      : url;
  }

  async set(owner: ProxyOwner, url: string, password: string): Promise<void> {
    this.keep(owner, await this.secrets.set(nameOf(owner), url, password));
  }

  async moveIn(owner: ProxyOwner, url: string, password: string): Promise<void> {
    this.keep(owner, await this.secrets.moveIn(nameOf(owner), url, password));
  }

  async delete(owner: ProxyOwner): Promise<void> {
    await this.secrets.delete(nameOf(owner));
    this.keep(owner, undefined);
  }

  async getStatus(owner: ProxyOwner, url: string): Promise<SecretStatus> {
    const isAvailable = await this.isAvailable();

    if (isAvailable) {
      // Read again, as the secret store may have been locked when the application started.
      await this.load(owner);
    }

    const stored = this.passwords.get(nameOf(owner));

    return { isAvailable, isStored: isAvailable && stored !== undefined && this.secrets.isFor(stored, url) };
  }

  private keep(owner: ProxyOwner, stored: StoredSecret | undefined) {
    runInAction(() => {
      if (stored) {
        this.passwords.set(nameOf(owner), stored);
      } else {
        this.passwords.delete(nameOf(owner));
      }
    });
  }
}
