/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import directoryForUserDataInjectable from "../../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../../common/cluster/cluster";
import isLinuxInjectable from "../../../../../common/vars/is-linux.injectable";
import clusterConnectionInjectable from "../../../../../main/cluster/cluster-connection.injectable";
import electronAppInjectable from "../../../../../main/electron-app/electron-app.injectable";
import fsInjectable from "../../../../../main/fs/fs.injectable";
import { getDiForUnitTesting } from "../../../../../main/getDiForUnitTesting";
import { createFakeSafeStorage } from "../../../../extension-credentials/main/__tests__/fake-safe-storage";
import safeStorageInjectable from "../../../../extension-credentials/main/safe-storage.injectable";
import deleteClusterChannelListenerInjectable from "../../../delete-dialog/main/delete-channel-listener.injectable";
import clustersStateInjectable from "../../../storage/common/state.injectable";
import externalPrometheusSecretListenerInjectable from "../external-prometheus-secret-listener.injectable";
import externalPrometheusSecretsInjectable from "../external-prometheus-secrets.injectable";

import type { SecretResponse } from "../../../../address-bound-secrets/common/secret-status";
import type { AddressBoundSecrets } from "../../../../address-bound-secrets/main/address-bound-secrets";
import type { FakeSafeStorage } from "../../../../extension-credentials/main/__tests__/fake-safe-storage";
import type { ExternalPrometheusSecretRequest } from "../../common/channel";

const clusterId = "some-cluster-id";
const externalUrl = "https://mimir.example.com/prometheus";
const secret = "s3cret-that-must-not-leak";

describe("the secret for the external URL of Prometheus", () => {
  let fs: ReturnType<typeof fsInjectable.instantiate>;
  let safeStorage: FakeSafeStorage;
  let secrets: AddressBoundSecrets;
  let request: (request: ExternalPrometheusSecretRequest) => Promise<SecretResponse>;
  let deleteCluster: () => Promise<unknown>;

  const files = async () => {
    const directory = "/some-user-data/external-prometheus-secrets";
    const names = (await fs.pathExists(directory)) ? await fs.readdir(directory) : [];

    return Promise.all(names.map((name) => fs.readFile(`${directory}/${name}`, "utf-8")));
  };

  beforeEach(() => {
    safeStorage = createFakeSafeStorage();

    const di = getDiForUnitTesting();

    di.override(directoryForUserDataInjectable, () => "/some-user-data");
    di.override(safeStorageInjectable, () => safeStorage);
    di.override(isLinuxInjectable, () => true);
    di.override(electronAppInjectable, () => ({ whenReady: async () => {} }) as never);

    di.override(clusterConnectionInjectable, () => ({ disconnect: () => {} }) as never);

    runInAction(() =>
      di
        .inject(clustersStateInjectable)
        .set(clusterId, new Cluster({ contextName: "some-context", id: clusterId, kubeConfigPath: "/some/path" })),
    );

    fs = di.inject(fsInjectable);
    secrets = di.inject(externalPrometheusSecretsInjectable);
    request = async (value) => di.inject(externalPrometheusSecretListenerInjectable).handler(value);
    deleteCluster = async () => di.inject(deleteClusterChannelListenerInjectable).handler(clusterId);
  });

  it("is stored encrypted, and main reads it back for another path of the same host", async () => {
    expect(await request({ operation: "set", clusterId, externalUrl, secret })).toEqual({
      status: "fulfilled",
      isAvailable: true,
      isStored: true,
    });

    expect(await secrets.get(clusterId, "https://mimir.example.com/other")).toBe(secret);

    const stored = await files();

    expect(stored).toHaveLength(1);
    expect(stored[0]).not.toContain(secret);
    expect(stored[0]).not.toContain(Buffer.from(secret).toString("base64"));
  });

  it.each(["https://other.example.com/prometheus", "http://mimir.example.com", "https://mimir.example.com:8443"])(
    "is not given for %s",
    async (otherUrl) => {
      await request({ operation: "set", clusterId, externalUrl, secret });

      expect(await secrets.get(clusterId, otherUrl)).toBeUndefined();
      expect(await request({ operation: "status", clusterId, externalUrl: otherUrl })).toMatchObject({
        isStored: false,
      });
    },
  );

  it("is not in the answer to a request for the status", async () => {
    await request({ operation: "set", clusterId, externalUrl, secret });

    expect(await request({ operation: "status", clusterId, externalUrl })).toEqual({
      status: "fulfilled",
      isAvailable: true,
      isStored: true,
    });
  });

  it("is not stored without a secret store", async () => {
    safeStorage.backend = "basic_text";

    expect(await request({ operation: "status", clusterId, externalUrl })).toEqual({
      status: "fulfilled",
      isAvailable: false,
      isStored: false,
    });
    expect(await request({ operation: "set", clusterId, externalUrl, secret })).toMatchObject({ status: "rejected" });
    expect(await files()).toEqual([]);
  });

  it.each(["", "two\nlines", "zażółć"])("is refused when a header cannot carry it: %j", async (value) => {
    const response = await request({ operation: "set", clusterId, externalUrl, secret: value });

    expect(response).toEqual({
      status: "rejected",
      message: "The token or password must be printable ASCII characters",
    });
  });

  it("is refused for a cluster that does not exist", async () => {
    expect(await request({ operation: "set", clusterId: "../unknown", externalUrl, secret })).toEqual({
      status: "rejected",
      message: "Unknown cluster",
    });
    expect(await files()).toEqual([]);
  });

  it("is removed on request, without a secret store too", async () => {
    await request({ operation: "set", clusterId, externalUrl, secret });
    safeStorage.backend = "basic_text";
    await request({ operation: "delete", clusterId });

    expect(await files()).toEqual([]);
  });

  it("is removed with the cluster", async () => {
    await request({ operation: "set", clusterId, externalUrl, secret });
    await deleteCluster();

    expect(await files()).toEqual([]);
  });
});
