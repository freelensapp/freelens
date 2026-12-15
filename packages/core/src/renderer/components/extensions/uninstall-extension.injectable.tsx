/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { showErrorNotificationInjectable, showSuccessNotificationInjectable } from "@freelensapp/notifications";
import { getInjectable } from "@ogre-tools/injectable";
import { when } from "mobx";
import extensionInstallationStateStoreInjectable from "../../../extensions/extension-installation-state-store/extension-installation-state-store.injectable";
import extensionLoaderInjectable from "../../../extensions/extension-loader/extension-loader.injectable";
import { extensionDisplayName, getExtensionId, sanitizeExtensionName } from "../../../extensions/lens-extension";
import requestUninstallExtensionInjectable from "../../../features/extensions/discovery/renderer/request-uninstall-extension.injectable";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import { getMessageFromError } from "./get-message-from-error/get-message-from-error";

import type { LensExtensionId } from "../../../extensions/installed-extension";

const uninstallExtensionInjectable = getInjectable({
  id: "uninstall-extension",

  instantiate: (di) => {
    const extensionLoader = di.inject(extensionLoaderInjectable);
    const requestUninstallExtension = di.inject(requestUninstallExtensionInjectable);
    const extensionInstallationStateStore = di.inject(extensionInstallationStateStoreInjectable);
    const logger = di.inject(loggerInjectionToken);
    const showSuccessNotification = di.inject(showSuccessNotificationInjectable);
    const showErrorNotification = di.inject(showErrorNotificationInjectable);
    const userPreferences = di.inject(userPreferencesStateInjectable);

    const __removeExtensionOrderFromUserStore = (name: string) => {
      if (userPreferences.clusterPageMenuOrder) {
        const extensionName = sanitizeExtensionName(getExtensionId(name));
        delete userPreferences.clusterPageMenuOrder[extensionName];
      }
    };

    return async (extensionId: LensExtensionId): Promise<boolean> => {
      const ext = extensionLoader.getExtensionById(extensionId);

      if (!ext) {
        logger.debug(`[EXTENSIONS]: cannot uninstall ${extensionId}, was not installed`);

        return true;
      }

      const { manifest } = ext;
      const displayName = extensionDisplayName(manifest.name, manifest.version);

      try {
        logger.debug(`[EXTENSIONS]: trying to uninstall ${extensionId}`);
        extensionInstallationStateStore.setUninstalling(extensionId);

        // Main uninstalls: it owns the extension discovery and the files.
        const uninstalled = await requestUninstallExtension(extensionId);

        if (!uninstalled.callWasSuccessful) {
          throw new Error(uninstalled.error);
        }

        // wait for the ExtensionLoader to actually uninstall the extension
        await when(() => !extensionLoader.userExtensions.get().has(extensionId));

        __removeExtensionOrderFromUserStore(manifest.name);

        showSuccessNotification(
          <p>
            {"Extension "}
            <b>{displayName}</b>
            {" successfully uninstalled!"}
          </p>,
        );

        return true;
      } catch (error) {
        const message = getMessageFromError(error);

        logger.info(`[EXTENSION-UNINSTALL]: uninstalling ${displayName} has failed: ${error}`, { error });
        showErrorNotification(
          <p>
            {"Uninstalling extension "}
            <b>{displayName}</b>
            {" has failed: "}
            <em>{message}</em>
          </p>,
        );

        return false;
      } finally {
        // Remove uninstall state on uninstall failure
        extensionInstallationStateStore.clearUninstalling(extensionId);
      }
    };
  },
});

export default uninstallExtensionInjectable;
