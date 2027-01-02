/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import directoryForUserDataInjectable from "../../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import { Cluster } from "../../../../common/cluster/cluster";
import isLinuxInjectable from "../../../../common/vars/is-linux.injectable";
import clusterConnectionInjectable from "../../../../main/cluster/cluster-connection.injectable";
import electronAppInjectable from "../../../../main/electron-app/electron-app.injectable";
import fsInjectable from "../../../../main/fs/fs.injectable";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import deleteClusterChannelListenerInjectable from "../../../cluster/delete-dialog/main/delete-channel-listener.injectable";
import clustersStateInjectable from "../../../cluster/storage/common/state.injectable";
import { createFakeSafeStorage } from "../../../extension-credentials/main/__tests__/fake-safe-storage";
import safeStorageInjectable from "../../../extension-credentials/main/safe-storage.injectable";
import userPreferencesStateInjectable from "../../../user-preferences/common/state.injectable";
import getHttpsProxyInjectable from "../get-https-proxy.injectable";
import prepareProxyPasswordsInjectable from "../prepare-proxy-passwords.injectable";
import proxyPasswordListenerInjectable from "../proxy-password-listener.injectable";

import type { SecretResponse } from "../../../address-bound-secrets/common/secret-status";
import type { FakeSafeStorage } from "../../../extension-credentials/main/__tests__/fake-safe-storage";
import type { UserPreferencesState } from "../../../user-preferences/common/state.injectable";
import type { ProxyOwner, ProxyPasswordRequest } from "../../common/channel";
import type { GetHttpsProxy } from "../get-https-proxy.injectable";

const clusterId = "some-cluster-id";
const url = "http://user@proxy.example.com:8080";
const password = "p@ss/w0rd";
const fullUrl = "http://user:p%40ss%2Fw0rd@proxy.example.com:8080";

describe("the password of an HTTP proxy", () => {
  let fs: ReturnType<typeof fsInjectable.instantiate>;
  let safeStorage: FakeSafeStorage;
  let logged: string[];
  let cluster: Cluster;
  let preferences: UserPreferencesState;
  let getHttpsProxy: GetHttpsProxy;
  let request: (request: ProxyPasswordRequest) => Promise<SecretResponse>;
  let deleteCluster: () => Promise<unknown>;
  let prepare: () => Promise<unknown>;

  const files = async () => {
    const directory = "/some-user-data/proxy-passwords";
    const names = (await fs.pathExists(directory)) ? await fs.readdir(directory) : [];

    return Promise.all(names.map((name) => fs.readFile(`${directory}/${name}`, "utf-8")));
  };

  /** A new run of the application, with the settings and the files of the previous one. */
  const start = () => {
    const previous = fs && {
      fs,
      applicationUrl: preferences.httpsProxy,
      clusterUrl: cluster.preferences.httpsProxy,
    };
    const di = getDiForUnitTesting();
    const log = (...args: unknown[]) => void logged.push(args.map((arg) => JSON.stringify(arg)).join(" "));

    di.override(directoryForUserDataInjectable, () => "/some-user-data");
    di.override(safeStorageInjectable, () => safeStorage);
    di.override(isLinuxInjectable, () => true);
    di.override(electronAppInjectable, () => ({ whenReady: async () => {} }) as never);
    di.override(clusterConnectionInjectable, () => ({ disconnect: () => {} }) as never);
    di.override(loggerInjectionToken, () => ({ debug: log, info: log, warn: log, error: log, silly: log }));

    if (previous) {
      di.override(fsInjectable, () => previous.fs);
    }

    fs = di.inject(fsInjectable);
    preferences = di.inject(userPreferencesStateInjectable);
    cluster = new Cluster({ contextName: "some-context", id: clusterId, kubeConfigPath: "/some/path" });
    runInAction(() => {
      preferences.httpsProxy = previous?.applicationUrl;
      cluster.preferences.httpsProxy = previous?.clusterUrl;
      di.inject(clustersStateInjectable).set(clusterId, cluster);
    });
    getHttpsProxy = di.inject(getHttpsProxyInjectable);
    request = async (value) => di.inject(proxyPasswordListenerInjectable).handler(value);
    deleteCluster = async () => di.inject(deleteClusterChannelListenerInjectable).handler(clusterId);
    prepare = async () => di.inject(prepareProxyPasswordsInjectable).run();
  };

  beforeEach(() => {
    fs = undefined as never;
    logged = [];
    safeStorage = createFakeSafeStorage();
    start();
  });

  describe.each<[string, ProxyOwner, () => { get: () => string | undefined; set: (value: string) => void }]>([
    [
      "of the preferences",
      { kind: "application" },
      () => ({ get: () => preferences.httpsProxy, set: (value) => (preferences.httpsProxy = value) }),
    ],
    [
      "of a cluster",
      { kind: "cluster", clusterId },
      () => ({ get: () => cluster.preferences.httpsProxy, set: (value) => (cluster.preferences.httpsProxy = value) }),
    ],
  ])("%s", (_, owner, getSettings) => {
    const setUrl = (value: string) => runInAction(() => getSettings().set(value));
    const completeUrl = () => getHttpsProxy(owner.kind === "cluster" ? cluster : undefined);

    it("is stored encrypted, and put into the URL at once", async () => {
      setUrl(url);
      expect(completeUrl()).toBe(url);

      expect(await request({ operation: "set", owner, url, password })).toEqual({
        status: "fulfilled",
        isAvailable: true,
        isStored: true,
      });
      expect(completeUrl()).toBe(fullUrl);
      expect(getSettings().get()).toBe(url);

      await request({ operation: "set", owner, url, password: "changed" });
      expect(completeUrl()).toBe("http://user:changed@proxy.example.com:8080");

      const [stored, ...others] = await files();

      expect(others).toEqual([]);
      expect(stored).not.toContain("changed");
    });

    it("is in the URL after a restart, before anything else runs", async () => {
      setUrl(url);
      await request({ operation: "set", owner, url, password });
      start();
      await prepare();

      expect(completeUrl()).toBe(fullUrl);
    });

    it("is not given to another proxy, and is still there when the user goes back", async () => {
      setUrl(url);
      await request({ operation: "set", owner, url, password });

      for (const other of [
        "http://user@other.example.com:8080",
        "http://user@proxy.example.com:3128",
        "https://user@proxy.example.com:8080",
      ]) {
        setUrl(other);
        expect(completeUrl()).toBe(other);
        expect(await request({ operation: "status", owner, url: other })).toMatchObject({ isStored: false });
      }

      start();
      await prepare();
      setUrl(url);
      expect(completeUrl()).toBe(fullUrl);
    });

    it("is removed on request, without a secret store too", async () => {
      setUrl(url);
      await request({ operation: "set", owner, url, password });
      safeStorage.backend = "basic_text";

      expect(await request({ operation: "delete", owner })).toMatchObject({ status: "fulfilled", isStored: false });
      expect(completeUrl()).toBe(url);
      expect(await files()).toEqual([]);
    });

    it("is not stored without a secret store, nor for a URL that is not one of a proxy", async () => {
      expect(await request({ operation: "set", owner, url: "ftp://proxy", password })).toMatchObject({
        status: "rejected",
      });
      safeStorage.backend = "basic_text";
      expect(await request({ operation: "set", owner, url, password })).toMatchObject({ status: "rejected" });
      expect(await request({ operation: "status", owner, url })).toEqual({
        status: "fulfilled",
        isAvailable: false,
        isStored: false,
      });
      expect(await files()).toEqual([]);
    });

    describe("when it is still in the settings at the start", () => {
      beforeEach(() => setUrl(fullUrl));

      it("moves to the encrypted storage", async () => {
        await prepare();

        expect(getSettings().get()).toBe(url);
        expect(completeUrl()).toBe(fullUrl);
        expect(await files()).toHaveLength(1);
        expect(logged.join("\n")).not.toMatch(/p@ss|p%40ss/);
      });

      it("stays there and keeps working without a secret store, and moves on a later start that has one", async () => {
        safeStorage.backend = "basic_text";
        await prepare();

        expect(getSettings().get()).toBe(fullUrl);
        expect(completeUrl()).toBe(fullUrl);
        expect(await files()).toEqual([]);

        safeStorage.backend = "gnome_libsecret";
        start();
        await prepare();

        expect(getSettings().get()).toBe(url);
        expect(completeUrl()).toBe(fullUrl);
      });

      it("stays there when it cannot be read back, and the move can be repeated", async () => {
        const { decryptStringAsync } = safeStorage;

        safeStorage.decryptStringAsync = async () => {
          throw new Error("some failure");
        };
        await prepare();

        expect(getSettings().get()).toBe(fullUrl);
        expect(completeUrl()).toBe(fullUrl);

        safeStorage.decryptStringAsync = decryptStringAsync;
        start();
        await prepare();

        expect(getSettings().get()).toBe(url);
        expect(completeUrl()).toBe(fullUrl);
      });

      it("replaces the one that an interrupted move or an earlier version left in the storage", async () => {
        await request({ operation: "set", owner, url, password: "old" });
        start();
        await prepare();

        expect(getSettings().get()).toBe(url);
        expect(completeUrl()).toBe(fullUrl);
      });
    });
  });

  it("is removed with the cluster, and the one of the preferences stays", async () => {
    await request({ operation: "set", owner: { kind: "application" }, url, password });
    await request({ operation: "set", owner: { kind: "cluster", clusterId }, url, password });
    expect(await files()).toHaveLength(2);

    await deleteCluster();

    expect(await files()).toHaveLength(1);
  });

  it("is refused for a cluster that does not exist", async () => {
    expect(
      await request({ operation: "set", owner: { kind: "cluster", clusterId: "unknown" }, url, password }),
    ).toEqual({ status: "rejected", message: "Unknown cluster" });
  });

  it("does not ask for the secret store when no proxy has a password", async () => {
    safeStorage.isAsyncEncryptionAvailable = vi.fn(async () => true);
    runInAction(() => (preferences.httpsProxy = url));
    await prepare();

    expect(safeStorage.isAsyncEncryptionAvailable).not.toHaveBeenCalled();
  });
});
