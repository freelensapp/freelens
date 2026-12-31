/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeApplicationIsLoadingInjectionToken } from "@freelensapp/application";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import joinPathsInjectable from "../../../common/path/join-paths.injectable";
import fsInjectable from "../../../main/fs/fs.injectable";
import clustersStateInjectable from "../../cluster/storage/common/state.injectable";
import initClusterStoreInjectable from "../../cluster/storage/main/init.injectable";
import userPreferencesStateInjectable from "../../user-preferences/common/state.injectable";
import { addressOfProxyUrl, passwordOfProxyUrl, withoutProxyPassword } from "../common/proxy-url";
import proxyPasswordsInjectable, { proxyPasswordsDirectoryName } from "./proxy-passwords.injectable";

import type { ProxyOwner } from "../common/channel";

interface ProxyInSettings {
  owner: ProxyOwner;
  name: string;
  getUrl: () => string | undefined;
  setUrl: (url: string) => void;
}

/**
 * Reads the passwords of the proxies before the application is loaded, so that the first request goes out with one, and
 * moves the passwords that are still in clear text in the settings to the encrypted storage. A password that cannot be
 * moved stays in the settings, where it keeps working, and is tried again on the next start.
 */
const prepareProxyPasswordsInjectable = getInjectable({
  id: "prepare-proxy-passwords",

  instantiate: (di) => ({
    run: async () => {
      const logger = di.inject(loggerInjectionToken);
      const passwords = di.inject(proxyPasswordsInjectable);
      const preferences = di.inject(userPreferencesStateInjectable);
      const { pathExists } = di.inject(fsInjectable);
      const directory = di.inject(joinPathsInjectable)(
        di.inject(directoryForUserDataInjectable),
        proxyPasswordsDirectoryName,
      );

      const proxies: ProxyInSettings[] = [
        {
          owner: { kind: "application" as const },
          name: "the preferences",
          getUrl: () => preferences.httpsProxy,
          setUrl: (url: string) => (preferences.httpsProxy = url),
        },
        ...[...di.inject(clustersStateInjectable).values()].map((cluster) => ({
          owner: { kind: "cluster" as const, clusterId: cluster.id },
          name: `the cluster ${cluster.id}`,
          getUrl: () => cluster.preferences.httpsProxy,
          setUrl: (url: string) => (cluster.preferences.httpsProxy = url),
        })),
      ].filter(({ getUrl }) => getUrl());

      const load = async ({ owner, name }: ProxyInSettings) => {
        try {
          await passwords.load(owner);
        } catch (error) {
          logger.warn(`[PROXY-PASSWORD]: could not read the password of the proxy of ${name}: ${error}`);
        }
      };

      const move = async ({ owner, name, getUrl, setUrl }: ProxyInSettings) => {
        const url = getUrl() ?? "";

        try {
          await passwords.moveIn(owner, withoutProxyPassword(url), passwordOfProxyUrl(url) ?? "");

          runInAction(() => {
            if (getUrl() === url) {
              setUrl(withoutProxyPassword(url));
            }
          });
          logger.info(`[PROXY-PASSWORD]: moved the password of the proxy of ${name} to the encrypted storage`);
        } catch (error) {
          logger.warn(
            `[PROXY-PASSWORD]: could not move the password of the proxy of ${name}, which stays in the settings: ${error}`,
          );
        }
      };

      const isInSettings = ({ getUrl }: ProxyInSettings) => passwordOfProxyUrl(getUrl() ?? "") !== undefined;

      // The secret store of the system, which may ask the user to unlock it, is needed only when there is a password.
      if (await pathExists(directory)) {
        await Promise.all(proxies.filter((proxy) => !isInSettings(proxy)).map(load));
      }

      const toMove = proxies.filter((proxy) => isInSettings(proxy) && addressOfProxyUrl(proxy.getUrl() ?? ""));

      if (toMove.length === 0) {
        return;
      }

      if (!(await passwords.isAvailable().catch(() => false))) {
        logger.warn(
          "[PROXY-PASSWORD]: the system has no secret store, so the stored passwords of proxies stay in the settings, not encrypted",
        );

        return;
      }

      await Promise.all(toMove.map(move));
    },
    runAfter: initClusterStoreInjectable,
  }),

  injectionToken: beforeApplicationIsLoadingInjectionToken,
});

export default prepareProxyPasswordsInjectable;
