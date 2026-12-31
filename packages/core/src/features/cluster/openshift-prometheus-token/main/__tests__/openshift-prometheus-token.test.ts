/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
import moveOpenShiftPrometheusTokensInjectable from "../move-openshift-prometheus-tokens.injectable";
import openShiftPrometheusTokenListenerInjectable from "../openshift-prometheus-token-listener.injectable";
import openShiftPrometheusTokensInjectable from "../openshift-prometheus-tokens.injectable";

import type { SecretResponse } from "../../../../address-bound-secrets/common/secret-status";
import type { AddressBoundSecrets } from "../../../../address-bound-secrets/main/address-bound-secrets";
import type { FakeSafeStorage } from "../../../../extension-credentials/main/__tests__/fake-safe-storage";
import type { OpenShiftPrometheusTokenRequest } from "../../common/channel";

const clusterId = "some-cluster-id";
const directUrl = "https://prometheus.example.com/base";
const token = "sha256~t0ken-that-must-not-leak";

describe("the bearer token of the Prometheus of OpenShift", () => {
  let fs: ReturnType<typeof fsInjectable.instantiate>;
  let safeStorage: FakeSafeStorage;
  let tokens: AddressBoundSecrets;
  let cluster: Cluster;
  let request: (request: OpenShiftPrometheusTokenRequest) => Promise<SecretResponse>;
  let deleteCluster: () => Promise<unknown>;
  let moveTokens: () => Promise<unknown>;

  const files = async () => {
    const directory = "/some-user-data/openshift-prometheus-tokens";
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

    cluster = new Cluster({ contextName: "some-context", id: clusterId, kubeConfigPath: "/some/path" });
    runInAction(() => di.inject(clustersStateInjectable).set(clusterId, cluster));

    fs = di.inject(fsInjectable);
    tokens = di.inject(openShiftPrometheusTokensInjectable);
    request = async (value) => di.inject(openShiftPrometheusTokenListenerInjectable).handler(value);
    deleteCluster = async () => di.inject(deleteClusterChannelListenerInjectable).handler(clusterId);
    moveTokens = async () => di.inject(moveOpenShiftPrometheusTokensInjectable).run();
  });

  it("is stored encrypted, and main reads it back for another path of the same host", async () => {
    expect(await request({ operation: "set", clusterId, directUrl, token })).toEqual({
      status: "fulfilled",
      isAvailable: true,
      isStored: true,
    });
    expect(await tokens.get(clusterId, "https://prometheus.example.com")).toBe(token);

    const [stored, ...others] = await files();

    expect(others).toEqual([]);
    expect(stored).not.toContain(token);
    expect(stored).not.toContain(Buffer.from(token).toString("base64"));
  });

  it.each([
    "https://other.example.com",
    "http://prometheus.example.com",
    "https://prometheus.example.com:8443",
    "no url",
  ])("is not given for %s", async (otherUrl) => {
    await request({ operation: "set", clusterId, directUrl, token });

    expect(await tokens.get(clusterId, otherUrl)).toBeUndefined();
    expect(await request({ operation: "status", clusterId, directUrl: otherUrl })).toMatchObject({ isStored: false });
  });

  it("is not in the answer to a request for the status", async () => {
    await request({ operation: "set", clusterId, directUrl, token });

    expect(await request({ operation: "status", clusterId, directUrl })).toEqual({
      status: "fulfilled",
      isAvailable: true,
      isStored: true,
    });
  });

  it("is not stored without a secret store", async () => {
    safeStorage.backend = "basic_text";

    expect(await request({ operation: "status", clusterId, directUrl })).toEqual({
      status: "fulfilled",
      isAvailable: false,
      isStored: false,
    });
    expect(await request({ operation: "set", clusterId, directUrl, token })).toMatchObject({ status: "rejected" });
    expect(await files()).toEqual([]);
  });

  it.each(["", "two\nlines", "zażółć"])("is refused when a header cannot carry it: %j", async (value) => {
    expect(await request({ operation: "set", clusterId, directUrl, token: value })).toEqual({
      status: "rejected",
      message: "The token must be printable ASCII characters",
    });
  });

  it("is refused for a cluster that does not exist", async () => {
    expect(await request({ operation: "set", clusterId: "../unknown", directUrl, token })).toEqual({
      status: "rejected",
      message: "Unknown cluster",
    });
    expect(await files()).toEqual([]);
  });

  it("does not quote a damaged secret in the error", async () => {
    safeStorage.decryptStringAsync = async () => ({ result: `${token}{`, shouldReEncrypt: false });
    await request({ operation: "set", clusterId, directUrl, token });

    const response = await request({ operation: "status", clusterId, directUrl });

    expect(response).toMatchObject({ status: "rejected" });
    expect(JSON.stringify(response)).not.toContain(token);
  });

  it("is removed on request, without a secret store too", async () => {
    await request({ operation: "set", clusterId, directUrl, token });
    safeStorage.backend = "basic_text";
    await request({ operation: "delete", clusterId });

    expect(await files()).toEqual([]);
  });

  it("is removed with the cluster", async () => {
    await request({ operation: "set", clusterId, directUrl, token });
    await deleteCluster();

    expect(await files()).toEqual([]);
  });

  describe("when it is still in the settings at the start", () => {
    const address = { namespace: "", service: "", port: 0, prefix: "/some-prefix", directUrl };

    beforeEach(() => {
      cluster.preferences.prometheus = { ...address, bearerToken: token };
    });

    it("moves to the encrypted storage, and the other settings stay", async () => {
      await moveTokens();

      expect(await tokens.get(clusterId, directUrl)).toBe(token);
      expect(cluster.preferences.prometheus).toEqual({ ...address, bearerToken: undefined });
      expect(JSON.stringify(cluster.toJSON())).not.toContain(token);
    });

    it("moves whatever provider is chosen", async () => {
      cluster.preferences.prometheusProvider = { type: "operator" };
      await moveTokens();

      expect(await tokens.get(clusterId, directUrl)).toBe(token);
      expect(cluster.preferences.prometheus?.bearerToken).toBeUndefined();
    });

    it("stays there without a secret store, and moves on a later start that has one", async () => {
      safeStorage.backend = "basic_text";
      await moveTokens();

      expect(cluster.preferences.prometheus?.bearerToken).toBe(token);
      expect(await files()).toEqual([]);

      safeStorage.backend = "gnome_libsecret";
      await moveTokens();

      expect(cluster.preferences.prometheus?.bearerToken).toBeUndefined();
      expect(await tokens.get(clusterId, directUrl)).toBe(token);
    });

    it("stays there when it cannot be read back, and the move can be repeated", async () => {
      const { decryptStringAsync } = safeStorage;

      safeStorage.decryptStringAsync = async () => {
        throw new Error("some failure");
      };
      await moveTokens();

      expect(cluster.preferences.prometheus?.bearerToken).toBe(token);

      safeStorage.decryptStringAsync = decryptStringAsync;
      await moveTokens();

      expect(cluster.preferences.prometheus?.bearerToken).toBeUndefined();
      expect(await tokens.get(clusterId, directUrl)).toBe(token);
    });

    it("moves when an earlier move stored it, but did not get to remove it from the settings", async () => {
      await tokens.moveIn(clusterId, directUrl, token);
      await moveTokens();

      expect(cluster.preferences.prometheus?.bearerToken).toBeUndefined();
      expect(await tokens.get(clusterId, directUrl)).toBe(token);
    });

    it.each([undefined, "prometheus.example.com"])(
      "stays there when it has no address to belong to: %s",
      async (url) => {
        cluster.preferences.prometheus = { ...address, directUrl: url, bearerToken: token };
        await moveTokens();

        expect(cluster.preferences.prometheus?.bearerToken).toBe(token);
        expect(await files()).toEqual([]);
      },
    );
  });

  it("does not ask for the secret store when there is nothing to move", async () => {
    const isAsyncEncryptionAvailable = vi.fn(async () => true);

    safeStorage.isAsyncEncryptionAvailable = isAsyncEncryptionAvailable;
    await moveTokens();

    expect(isAsyncEncryptionAvailable).not.toHaveBeenCalled();
  });
});
