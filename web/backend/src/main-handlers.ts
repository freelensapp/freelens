/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeClients } from "./kube.ts";
import type { WsBridge } from "./ws-bridge.ts";

// Virtual app paths for the browser (the Electron main returns real OS paths).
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

// The catalog channels of the renderer's own CatalogEntityRegistry.init():
// it sends "catalog:init" once and then listens on "catalog:items". Mirrors
// packages/core/src/common/ipc/catalog.ts; keep the two in lockstep.
const CATALOG_INIT_CHANNEL = "catalog:init";
const CATALOG_ITEMS_CHANNEL = "catalog:items";

interface KubernetesClusterEntity {
  apiVersion: string;
  kind: string;
  metadata: { uid: string; name: string; source: string; labels: Record<string, string> };
  spec: { kubeconfigPath: string; kubeconfigContext: string };
  status: { phase: string };
}

/**
 * The kubeconfig's contexts as catalog entities, the shape the Electron main's
 * catalog syncs to the renderer. The current context is the connected one; the
 * rest are offered for connecting.
 */
function catalogEntities(kube: KubeClients): KubernetesClusterEntity[] {
  const { contexts, currentContext } = kube.listContexts();
  const kubeconfigPath = kube.kubeConfigPath();

  return contexts.map((context) => ({
    apiVersion: "entity.k8slens.dev/v1alpha1",
    kind: "KubernetesCluster",
    metadata: { uid: context.name, name: context.name, source: "local", labels: {} },
    spec: { kubeconfigPath, kubeconfigContext: context.name },
    status: { phase: context.name === currentContext ? "connected" : "disconnected" },
  }));
}

/**
 * The headless "main" side: the message-channel handlers the renderer requests
 * at startup and at runtime. This begins with the startup channels the inline
 * boot overrides used to cover, and grows toward the real main process's
 * responses (catalog, cluster state, ...). Everything else defaults to an empty
 * list in the bridge.
 */
export function registerMainHandlers(bridge: WsBridge, kube: KubeClients): void {
  bridge.onRequest("build-version", () => "1.0.0");
  bridge.onRequest("app-paths", () => virtualAppPaths);

  // The renderer's catalog asks for the items as soon as its registry starts;
  // answer that one renderer, as the Electron main's catalog sync does.
  bridge.onMessage(CATALOG_INIT_CHANNEL, (_payload, ctx) => {
    ctx.send(CATALOG_ITEMS_CHANNEL, catalogEntities(kube));
  });
}

/**
 * Push the current catalog to every connected renderer. Called when the
 * kubeconfig's contexts change on the main side (e.g. after switching context),
 * which is the reaction the Electron main runs on its entity registry.
 */
export function broadcastCatalog(bridge: WsBridge, kube: KubeClients): void {
  bridge.broadcast(CATALOG_ITEMS_CHANNEL, catalogEntities(kube));
}
