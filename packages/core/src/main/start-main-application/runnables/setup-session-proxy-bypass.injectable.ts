/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeApplicationIsLoadingInjectionToken } from "@freelensapp/application";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { session } from "electron";
import { reaction } from "mobx";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import loadUserPreferencesStorageInjectable from "../../../features/user-preferences/main/load-storage.injectable";
import { chromiumProxyServerOf, proxyRulesOfPacResult, sessionProxyConfigOf } from "./session-proxy-config";

/**
 * The proxy of the session of Electron, through which the renderer loads what
 * it takes from the network itself, such as the icons of the marketplace: the
 * HTTP Proxy preference when it is set, as main uses for its own requests,
 * otherwise the system proxy. Either way the local addresses, the frames of
 * the application among them, are reached directly. A change of the
 * preference applies at once.
 */
const setupSessionProxyBypassInjectable = getInjectable({
  id: "setup-session-proxy-bypass",

  instantiate: (di) => ({
    run: () => {
      const logger = di.inject(loggerInjectionToken);
      const userPreferencesState = di.inject(userPreferencesStateInjectable);

      // Read once, before the session is given a proxy of its own: afterwards
      // `resolveProxy` answers with that one.
      let systemProxyRules: Promise<string> | undefined;

      const apply = async (httpsProxy: string | undefined) => {
        try {
          systemProxyRules ??= session.defaultSession.resolveProxy("https://example.com").then(proxyRulesOfPacResult);

          const config = sessionProxyConfigOf(httpsProxy, await systemProxyRules);

          await session.defaultSession.setProxy(config);

          if (httpsProxy && chromiumProxyServerOf(httpsProxy)) {
            logger.info(`[PROXY-BYPASS] Using the proxy of the preferences, ${config.proxyRules}, for the session`);
          } else if (httpsProxy) {
            logger.warn(
              "[PROXY-BYPASS] The proxy of the preferences is not a URL Chromium can use; the session keeps the system proxy",
            );
          } else if (config.mode === "direct") {
            logger.info("[PROXY-BYPASS] No system proxy detected; using direct connection");
          } else {
            logger.info("[PROXY-BYPASS] Proxy bypass configured for local addresses while preserving system proxy");
          }
        } catch (error) {
          logger.error("[PROXY-BYPASS] Failed to configure the proxy of the session", { error });
        }
      };

      // One application at a time, in the order of the changes.
      let applying = Promise.resolve();

      reaction(
        () => userPreferencesState.httpsProxy,
        (httpsProxy) => {
          applying = applying.then(() => apply(httpsProxy));
        },
        { fireImmediately: true },
      );

      return applying;
    },

    runAfter: loadUserPreferencesStorageInjectable,
  }),

  causesSideEffects: true,

  injectionToken: beforeApplicationIsLoadingInjectionToken,
});

export default setupSessionProxyBypassInjectable;
