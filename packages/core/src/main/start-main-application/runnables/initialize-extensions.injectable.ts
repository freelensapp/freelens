/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { onLoadOfApplicationInjectionToken } from "@freelensapp/application";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import extensionLoaderInjectable from "../../../extensions/extension-loader/extension-loader.injectable";
import extensionDiscoveryInjectable from "../../../features/extensions/discovery/main/extension-discovery.injectable";
import setupShellInjectable from "../../../features/shell-sync/main/setup-shell.injectable";
import showErrorPopupInjectable from "../../electron-app/features/show-error-popup.injectable";

const initializeExtensionsInjectable = getInjectable({
  id: "initialize-extensions",

  instantiate: (di) => ({
    run: async () => {
      const logger = di.inject(loggerInjectionToken);
      const extensionDiscovery = di.inject(extensionDiscoveryInjectable);
      const extensionLoader = di.inject(extensionLoaderInjectable);
      const showErrorPopup = di.inject(showErrorPopupInjectable);

      logger.info("🧩 Initializing extensions");

      await extensionDiscovery.init();

      await extensionLoader.init();

      try {
        const extensions = await extensionDiscovery.load();

        // Start watching after bundled extensions are loaded
        extensionDiscovery.watchExtensions();

        // Subscribe to extensions that are copied or deleted to/from the extensions folder
        extensionDiscovery.events
          .on("add", (extension) => {
            extensionLoader.addExtension(extension);
          })
          .on("remove", (lensExtensionId) => {
            extensionLoader.removeExtension(lensExtensionId);
          })
          // A development extension was rebuilt under us. Its path did not
          // change, so this is neither a remove nor an add: the same extension
          // has to be torn down and imported again, in both processes.
          .on("rebuild", (extension) => {
            void extensionLoader.reloadDevelopmentExtension(extension.id);
          })
          // The same build was installed again, with a checksum it lacked
          // before or without one: the code is the same, only the flag moves.
          .on("verify", (extension) => {
            extensionLoader.setIsVerified(extension.id, extension.isVerified);
          });

        extensionLoader.initExtensions(extensions);
      } catch (error: any) {
        showErrorPopup("Freelens Error", `Could not load extensions${error?.message ? `: ${error.message}` : ""}`);

        console.error(error);
        console.trace();
      }
    },
    runAfter: setupShellInjectable,
  }),

  causesSideEffects: true,

  injectionToken: onLoadOfApplicationInjectionToken,
});

export default initializeExtensionsInjectable;
