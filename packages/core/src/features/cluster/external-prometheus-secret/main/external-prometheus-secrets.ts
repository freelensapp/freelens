/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { parseExternalPrometheusUrl } from "../common/parse-external-url";

import type { ClusterId } from "../../../../common/cluster-types";
import type { ExtensionCredentialsBackend } from "../../../extension-credentials/common/extension-credentials";
import type { ExternalPrometheusSecretStatus } from "../common/channel";

const key = "external-prometheus";

interface StoredSecret {
  origin: string;
  secret: string;
}

/**
 * The token or the password for the external URL of the Prometheus of each cluster, encrypted at rest.
 *
 * A secret is stored with the origin of the URL it was typed for, and given only for that origin, so a changed URL does
 * not send it to another host.
 */
export class ExternalPrometheusSecrets {
  constructor(private readonly store: ExtensionCredentialsBackend) {}

  async get(clusterId: ClusterId, externalUrl: string): Promise<string | undefined> {
    const { origin } = parseExternalPrometheusUrl(externalUrl);
    const value = await this.store.get(clusterId, key);

    if (value === undefined) {
      return undefined;
    }

    const stored = JSON.parse(value) as StoredSecret;

    return stored.origin === origin ? stored.secret : undefined;
  }

  async set(clusterId: ClusterId, externalUrl: string, secret: string): Promise<void> {
    // A header cannot carry anything else, and the error of `fetch` would quote the value.
    if (typeof secret !== "string" || !/^[\x20-\x7e]+$/.test(secret)) {
      throw new TypeError("The token or password must be printable ASCII characters");
    }

    const { origin } = parseExternalPrometheusUrl(externalUrl);

    await this.store.set(clusterId, key, JSON.stringify({ origin, secret } satisfies StoredSecret));
  }

  async delete(clusterId: ClusterId): Promise<void> {
    // The whole file rather than the key, which works without the secret store too.
    await this.store.remove(clusterId);
  }

  async getStatus(clusterId: ClusterId, externalUrl: string): Promise<ExternalPrometheusSecretStatus> {
    const isAvailable = await this.store.isAvailable();

    return { isAvailable, isStored: isAvailable && (await this.get(clusterId, externalUrl)) !== undefined };
  }
}
