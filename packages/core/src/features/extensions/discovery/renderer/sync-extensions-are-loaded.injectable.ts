/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import { ipcRendererOn } from "../../../../common/ipc";
import { extensionDiscoveryStateChannel } from "../../../../common/ipc/extension-handling";
import { requestInitialExtensionDiscovery } from "../../../../renderer/ipc";
import extensionsAreLoadedInjectable from "./extensions-are-loaded.injectable";

/**
 * Asks main whether the extensions are loaded, and follows every change main
 * broadcasts.
 */
const syncExtensionsAreLoadedInjectable = getInjectable({
  id: "sync-extensions-are-loaded",
  instantiate: (di) => {
    const extensionsAreLoaded = di.inject(extensionsAreLoadedInjectable);
    const onMessage = ({ isLoaded }: { isLoaded: boolean }) => runInAction(() => extensionsAreLoaded.set(isLoaded));

    return () => {
      ipcRendererOn(extensionDiscoveryStateChannel, (_event, message: { isLoaded: boolean }) => onMessage(message));

      // Main never unloads the extensions, so an answer which says they are not
      // loaded is never newer than a broadcast which says they are.
      void requestInitialExtensionDiscovery().then(({ isLoaded }) => {
        if (isLoaded) {
          onMessage({ isLoaded });
        }
      });
    };
  },
  causesSideEffects: true,
});

export default syncExtensionsAreLoadedInjectable;
