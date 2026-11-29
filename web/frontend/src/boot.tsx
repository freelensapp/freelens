/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The app entry: boot the REAL Freelens renderer in a plain browser and render
// its real app shell (ReactApplication + its registered children: sidebar,
// layout, routed pages). This uses the app's own getDiForUnitTesting to fully
// wire the renderer DI (every injectable + the fake-fs overrides), which is the
// closest working full-renderer container, then renders the real root
// component. Served at / on the backend's origin, so the renderer's own router
// owns the path; the earlier hand-written UI is kept at /demo.html.

import "./node-globals.ts";
import "../../../packages/core/src/renderer/components/app.scss";

import { applicationFeature, startApplicationInjectionToken } from "@freelensapp/application";
import { registerFeature } from "@freelensapp/feature-core";
import { keyboardShortcutsFeature } from "@freelensapp/keyboard-shortcuts";
import { storesAndApisCanBeCreatedInjectionToken } from "@freelensapp/kube-api-specifics";
import {
  enlistMessageChannelListenerInjectionToken,
  requestFromChannelInjectionToken,
  sendMessageToChannelInjectionToken,
} from "@freelensapp/messaging";
import { reactApplicationFeature } from "@freelensapp/react-application";
import { createBrowserHistory, historyInjectionToken } from "@freelensapp/routing";
import { computed, observable, runInAction } from "mobx";
import appPathsInjectable from "../../../packages/core/src/common/app-paths/app-paths.injectable.ts";
import { Cluster } from "../../../packages/core/src/common/cluster/cluster.ts";
import fetchInjectable from "../../../packages/core/src/common/fetch/fetch.injectable.ts";
import { apiBaseServerAddressInjectionToken } from "../../../packages/core/src/common/k8s-api/api-base-configs.ts";
import platformInjectable from "../../../packages/core/src/common/vars/platform.injectable.ts";
import productNameInjectable from "../../../packages/core/src/common/vars/product-name.injectable.ts";
import { defaultThemePreference } from "../../../packages/core/src/common/vars.ts";
import { activateClusterChannel } from "../../../packages/core/src/features/cluster/activation/common/channels.ts";
import clustersStateInjectable from "../../../packages/core/src/features/cluster/storage/common/state.injectable.ts";
import initClusterStoreInjectable from "../../../packages/core/src/features/cluster/storage/renderer/init.injectable.ts";
import loadEnabledExtensionsStorageInjectable from "../../../packages/core/src/features/extensions/enabled/renderer/load-storage.injectable.ts";
import selectedNamespacesStorageInjectable from "../../../packages/core/src/features/namespace-filtering/renderer/storage.injectable.ts";
import themePreferenceInjectable from "../../../packages/core/src/features/user-preferences/common/theme-preference.injectable.ts";
import bootstrapInjectable from "../../../packages/core/src/renderer/bootstrap.injectable.ts";
import hostedClusterInjectable from "../../../packages/core/src/renderer/cluster-frame-context/hosted-cluster.injectable.ts";
import hostedClusterIdInjectable from "../../../packages/core/src/renderer/cluster-frame-context/hosted-cluster-id.injectable.ts";
import windowControlsTopBarItemInjectable from "../../../packages/core/src/renderer/components/layout/top-bar/top-bar-items/window-controls/window-controls-top-bar-item.injectable.ts";
import initClusterFrameInjectable from "../../../packages/core/src/renderer/frames/cluster-frame/init-cluster-frame/init-cluster-frame.injectable.ts";
import initRootFrameInjectable from "../../../packages/core/src/renderer/frames/root-frame/init-root-frame.injectable.ts";
import { getDiForUnitTesting } from "../../../packages/core/src/renderer/getDiForUnitTesting.tsx";
import subscribeStoresInjectable from "../../../packages/core/src/renderer/kube-watch-api/subscribe-stores.injectable.ts";
import { metricsFeature } from "../../../packages/core/src/renderer/library.ts";
import applyLensThemeInjectable from "../../../packages/core/src/renderer/themes/apply-lens-theme.injectable.ts";
import systemThemeConfigurationInjectable from "../../../packages/core/src/renderer/themes/system-theme.injectable.ts";
import ipcRendererInjectable from "../../../packages/core/src/renderer/utils/channel/ipc-renderer.injectable.ts";
import createStorageInjectable from "../../../packages/core/src/renderer/utils/create-storage/create-storage.injectable.ts";
import provideInitialValuesForSyncBoxesInjectable from "../../../packages/core/src/renderer/utils/sync-box/provide-initial-values-for-sync-boxes.injectable.ts";
import { getFrameClusterId } from "./web-frame.ts";
import { getWsIpcRenderer } from "./ws-ipc.ts";

const di = getDiForUnitTesting();

// getDiForUnitTesting prevents side-effect injectables (it is built for tests);
// rendering the real app root needs them, like the production container.
di.permitSideEffects();

// Features the production renderer registers that getDiForUnitTesting omits —
// notably react-application (the react-root) and application (startApplication).
runInAction(() => {
  registerFeature(di, applicationFeature, reactApplicationFeature, keyboardShortcutsFeature, metricsFeature);
});

// The kube-object API talks to this page's own origin, where the backend
// proxies /api-kube. (storesAndApisCanBeCreated is left as the real value: it
// derives from hostedClusterId, so it is false in the root/catalog frame and
// true once a cluster is hosted below.)
di.override(apiBaseServerAddressInjectionToken, () => globalThis.location.origin);

// getDiForUnitTesting global-overrides `fetchInjectable` (id "fetch") with a
// throwing test fake ("Tried to invoke fetch without override"). Restore the
// real browser fetch, exactly as browser-fetch.injectable does in the
// production renderer, so the kube-object stores reach /api-kube.
di.override(fetchInjectable, () => (url, init) => globalThis.fetch(url, init as RequestInit) as never);

// In a cluster frame (see ./web-frame.ts) the real cluster view renders. The
// hosted cluster is normally resolved from the per-cluster iframe's host + the
// main-synced cluster store; here we construct it from the frame's context (a
// Cluster is just a model). storesAndApisCanBeCreated then becomes true and the
// kube-object stores fetch through /api-kube.
const selectedCluster = getFrameClusterId();

// One instance: it is the hosted cluster, and it is also the entry of the
// cluster store that `getClusterById` looks up when the state arrives.
const hostedCluster = selectedCluster
  ? new Cluster({
      id: selectedCluster,
      contextName: selectedCluster,
      kubeConfigPath: "/virtual/kubeconfig",
      accessibleNamespaces: [],
    })
  : undefined;

if (hostedCluster) {
  di.override(hostedClusterIdInjectable, () => selectedCluster);
  di.override(hostedClusterInjectable, () => hostedCluster);
}

// `platform` reads Node's process.platform, which getDiForUnitTesting pins to
// "darwin" so tests are platform-independent. Left alone, the web app is a mac
// everywhere: mac window chrome, mac-only menu items and Cmd shortcuts on a
// Windows or Linux browser. The platform that matters here is the viewer's, so
// read it from the browser rather than from whatever the backend runs on.
const viewerPlatform: "darwin" | "win32" | "linux" = (() => {
  const agent = globalThis.navigator;
  const name = `${(agent as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ""} ${agent?.platform ?? ""} ${agent?.userAgent ?? ""}`;

  if (/mac/i.test(name)) return "darwin";
  if (/win/i.test(name)) return "win32";

  return "linux";
})();

di.override(platformInjectable, () => viewerPlatform);

// The top bar offers minimize / maximize / close on Windows and Linux, where
// the Electron window has no OS title bar of its own. A browser tab has one,
// and nothing here owns a window to close, so the controls would be dead
// buttons: the item is the same, shown never.
di.override(windowControlsTopBarItemInjectable, () => ({
  id: "window-controls",
  orderNumber: 900,
  isShown: computed(() => false),
  Component: () => null,
}));

// App paths normally arrive from the main process; provide virtual ones.
const virtualAppPaths = {
  currentApp: "/virtual/app",
  home: "/home/user",
  appData: "/virtual/appData",
  userData: "/virtual/userData",
  sessionData: "/virtual/sessionData",
  temp: "/tmp",
  exe: "/virtual/exe",
  module: "/virtual/module",
  desktop: "/virtual/desktop",
  documents: "/virtual/documents",
  downloads: "/virtual/downloads",
  music: "/virtual/music",
  pictures: "/virtual/pictures",
  videos: "/virtual/videos",
  logs: "/virtual/logs",
  crashDumps: "/virtual/crashDumps",
  recent: "/virtual/recent",
};
di.override(appPathsInjectable, () => virtualAppPaths);

// Route the renderer's messaging layer over the WebSocket bridge to the headless
// main in the backend (/ws). These three tokens are the whole messaging surface;
// backing them with the WS ipc is the "httprender" equivalent of Electron IPC.
const wsIpc = getWsIpcRenderer();

// The legacy ipc surface (`ipcRendererInjectable`, and the `electron` module's
// own `ipcRenderer` via the browser stub) is the same bridge. The catalog's
// registry uses it directly, so this is what carries "catalog:init" /
// "catalog:items" between the renderer and the headless main.
di.override(ipcRendererInjectable, () => wsIpc as never);

di.override(
  requestFromChannelInjectionToken,
  () => (channel: { id: string }, payload?: unknown) => wsIpc.invoke(channel.id, payload),
);
di.override(
  sendMessageToChannelInjectionToken,
  () => (channel: { id: string }, payload?: unknown) => wsIpc.send(channel.id, payload),
);
di.override(
  enlistMessageChannelListenerInjectionToken,
  () =>
    ({ channel, handler }: { channel: { id: string }; handler: (m: unknown) => void }) => {
      const listener = (_event: unknown, message: unknown) => handler(message);
      wsIpc.on(channel.id, listener);
      return () => wsIpc.off(channel.id, listener);
    },
);

// getDiForUnitTesting global-overrides the history with an in-memory one (a
// test has no address bar), which leaves the renderer's router unaware of the
// URL: every load starts at "/" and navigation never shows. Restore the real
// browser history, as the production renderer has it, so the renderer owns the
// path — /pods opens the Pods page, the sidebar updates the address bar, and a
// reload or a shared link lands where it says. Which cluster's frame this is
// does not ride on the path (see ./web-frame.ts), so navigation cannot lose it.
di.override(historyInjectionToken, () => createBrowserHistory());

// Sync-box initial values are pushed from main over IPC; without main, skip the
// pull (the boxes keep their defaults) rather than iterating `undefined`.
di.override(provideInitialValuesForSyncBoxesInjectable, () => ({ run: async () => {} }));

// The system theme comes from Electron's nativeTheme; default to dark. It must
// be a settable observable (an init runnable assigns to it), not a computed.
di.override(systemThemeConfigurationInjectable, () => observable.box("dark"));

// Use a fixed theme variant rather than the system one, which avoids depending
// on Electron's nativeTheme. The name is the built-in theme, which `findTheme`
// falls back to anyway while no theme files are loaded.
di.override(themePreferenceInjectable, () => computed(() => ({ name: defaultThemePreference, variant: "dark" })));

// getDiForUnitTesting no-ops apply-lens-theme (tests do not paint). Restore the
// real behavior: write every theme color as a `--<name>` CSS custom property on
// <html> and toggle the `theme-light` body flag. Without this the theme CSS
// variables stay empty and the app renders unstyled (black-on-white). This is
// the production injectable's body verbatim.
di.override(applyLensThemeInjectable, () => (theme) => {
  for (const [name, value] of Object.entries(theme.colors)) {
    document.documentElement.style.setProperty(`--${name}`, value as string);
  }
  document.body.classList.toggle("theme-light", theme.type === "light");
});

// The cluster store is normally a file on disk that main keeps in sync, and
// loading it replaces whatever the state holds. The web app has exactly the one
// cluster of this frame, so seed that instead of loading the file — in the same
// init step, so the cluster-state-sync runnable that runs after it finds the
// cluster and applies the state the headless main pushes for it.
if (hostedCluster) {
  di.override(initClusterStoreInjectable, (dic) => ({
    run: () => {
      runInAction(() => dic.inject(clustersStateInjectable).set(hostedCluster.id, hostedCluster));
    },
  }));
}

// getDiForUnitTesting no-ops the bootstrap runnable, because it has side
// effects. It is what initialises the frame, and the root frame's init is
// where the catalog registry subscribes to "catalog:items" and asks main for
// the items, so without it the catalog stays empty. Restore it, running the
// frame initialisers the real bootstrap picks between — but not the Electron
// extension discovery it runs first, which needs a filesystem.
di.override(bootstrapInjectable, (dic) => ({
  run: async () => {
    const initializeFrame = process.isMainFrame
      ? dic.inject(initRootFrameInjectable)
      : dic.inject(initClusterFrameInjectable);

    try {
      await initializeFrame();
    } catch (error) {
      console.error("[freelens-web] frame initialization failed", error);
    }
  },
}));

// subscribeStores normally starts a streaming watch per store; the test
// container no-ops it. In the web app we do a one-shot load instead (fetch
// through /api-kube), which fills the resource pages with live data without the
// long-lived watch connection.
di.override(subscribeStoresInjectable, () => (stores: { loadAll?: () => unknown }[]) => {
  for (const store of stores) void store.loadAll?.();
  return () => {};
});

// Namespace-selection storage normally requires a hosted cluster; provide a
// default-backed storage so the catalog's ClusterManager renders.
di.override(selectedNamespacesStorageInjectable, (dic) =>
  dic.inject(createStorageInjectable)("selected_namespaces", ["default"]),
);

// Branding (product name) comes from the application-information the main
// process supplies; set it directly.
di.override(productNameInjectable, () => "Freelens");

// Extensions loading (a persistent store whose version comes from main) is not
// needed to paint the shell; skip it.
di.override(loadEnabledExtensionsStorageInjectable, () => ({ run: async () => {} }));

const startApplication = di.inject(startApplicationInjectionToken);
const requestFromChannel = di.inject(requestFromChannelInjectionToken);

void (async () => {
  if (selectedCluster) {
    // What the Electron app's cluster view requests before its frame loads:
    // the main process activates the cluster and discovers what its apiserver
    // serves. Here the headless main does the same
    // (web/backend/src/main-handlers.ts) and keeps the resulting ClusterState,
    // so the frame's own "initial-cluster-state-sync" request already carries
    // `resourcesToShow` and the router can match /pods on the first paint.
    try {
      await requestFromChannel(activateClusterChannel, { clusterId: selectedCluster });
    } catch (error) {
      console.error("[freelens-web] cluster activation failed", error);
    }
  }

  // startApplication runs the init runnables (which fill initializable state
  // like build-version and app-paths) and then renders the real app into #app,
  // exactly like freelens/src/renderer/index.ts. Rendering ReactApplication by
  // hand would skip the init phase and hit uninitialized-state errors.
  await startApplication();
})();
