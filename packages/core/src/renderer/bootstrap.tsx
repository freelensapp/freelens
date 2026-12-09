/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./components/app.scss";

import assert from "node:assert";
import extensionInstallationStateStoreInjectable from "../extensions/extension-installation-state-store/extension-installation-state-store.injectable";
import extensionLoaderInjectable from "../extensions/extension-loader/extension-loader.injectable";
import syncExtensionsAreLoadedInjectable from "../features/extensions/discovery/renderer/sync-extensions-are-loaded.injectable";
import initClusterFrameInjectable from "./frames/cluster-frame/init-cluster-frame/init-cluster-frame.injectable";
import initRootFrameInjectable from "./frames/root-frame/init-root-frame.injectable";

import type { DiContainerForInjection } from "@ogre-tools/injectable";

export async function bootstrap(di: DiContainerForInjection) {
  const rootElem = document.getElementById("app");

  assert(rootElem, "#app MUST exist");

  await di.inject(extensionLoaderInjectable).init();
  di.inject(syncExtensionsAreLoadedInjectable)();
  di.inject(extensionInstallationStateStoreInjectable).bindIpcListeners();

  let initializeApp;

  // TODO: Introduce proper architectural boundaries between root and cluster iframes
  if (process.isMainFrame) {
    initializeApp = di.inject(initRootFrameInjectable);
  } else {
    initializeApp = di.inject(initClusterFrameInjectable);
  }

  try {
    await initializeApp();
  } catch (error) {
    console.error(`[BOOTSTRAP]: view initialization error: ${error}`, {
      origin: location.href,
      isTopFrameView: process.isMainFrame,
    });
  }
}
