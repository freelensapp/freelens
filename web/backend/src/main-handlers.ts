/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { discoverKnownResources, formatKubeApiResources, type KubeApiResource } from "./discovery.ts";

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

// The cluster activation and state-sync channels of the renderer's own
// features (packages/core/src/features/cluster/{activation,state-sync}/common).
// The renderer requests activation when it opens a cluster frame and applies
// whatever state arrives on the sync channel to that cluster.
const ACTIVATE_CLUSTER_CHANNEL = "activate-cluster";
const DEACTIVATE_CLUSTER_CHANNEL = "deactivate-cluster";
const INITIAL_CLUSTER_STATES_CHANNEL = "initial-cluster-state-sync";
const CLUSTER_STATE_SYNC_CHANNEL = "cluster-state-sync";

// The themes of the themes directory, which the main process reads from disk
// (packages/core/src/features/theme/files/common/channels.ts). There is no
// themes directory here yet; the built-in themes are bundled in the renderer,
// so an empty state is the whole answer — and the renderer needs the shape,
// not an empty list, or the theme list reads `themes` of undefined.
const INITIAL_IMPORTED_THEMES_CHANNEL = "initial-imported-themes";

// The update check and the system theme, both of which the main process owns.
// Answered blindly, the update check's empty list reads as a new version and
// the app shows "Freelens v is available!" on every load.
const GET_LATEST_VERSION_CHANNEL = "get-latest-version-channel";
const INITIAL_SYSTEM_THEME_TYPE_CHANNEL = "initial-system-theme-type";

/** Mirrors ClusterState of packages/core/src/common/cluster-types.ts. */
interface ClusterState {
  online: boolean;
  disconnected: boolean;
  accessible: boolean;
  ready: boolean;
  isAdmin: boolean;
  allowedNamespaces: string[];
  resourcesToShow: string[];
  knownResources: KubeApiResource[];
  isGlobalWatchEnabled: boolean;
}

const disconnectedState: ClusterState = {
  online: false,
  disconnected: true,
  accessible: false,
  ready: false,
  isAdmin: false,
  allowedNamespaces: [],
  resourcesToShow: [],
  knownResources: [],
  isGlobalWatchEnabled: false,
};

// The state of every cluster this main has activated, which is what the
// renderer asks for at frame start and gets pushed on every change.
const clusterStates = new Map<string, ClusterState>();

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
 * Activate a cluster: make its context current, then read from its apiserver
 * what the renderer needs to show it — the resource types it serves and the
 * namespaces it allows. This is the headless equivalent of the Electron main's
 * cluster activation, and its result is pushed to the renderer as cluster
 * state, so `shouldShowResource` and the namespace selector work off real data.
 *
 * The cluster id is the kubeconfig context name in the web app, and activating
 * is what makes that context current, so the /api-kube proxy and the UI always
 * talk about the same cluster.
 */
async function activateCluster(bridge: WsBridge, kube: KubeClients, clusterId: string): Promise<void> {
  const { contexts } = kube.listContexts();

  if (!contexts.some((context) => context.name === clusterId)) {
    throw new Error(`No kubeconfig context named "${clusterId}"`);
  }

  kube.useContext(clusterId);

  const knownResources = await discoverKnownResources(kube);
  let allowedNamespaces: string[] = [];

  try {
    const namespaces = await kube.core().listNamespace();

    allowedNamespaces = namespaces.items.map((item) => item.metadata?.name).filter((name): name is string => !!name);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    console.warn(`[freelens-web] cannot list namespaces of ${clusterId}: ${message}`);
  }

  const state: ClusterState = {
    online: true,
    disconnected: false,
    accessible: true,
    ready: true,
    // Listing namespaces cluster-wide is what the admin-only parts of the UI
    // need; treat being able to do it as being an admin of this cluster.
    isAdmin: allowedNamespaces.length > 0,
    allowedNamespaces,
    resourcesToShow: formatKubeApiResources(knownResources),
    knownResources,
    isGlobalWatchEnabled: false,
  };

  clusterStates.set(clusterId, state);
  bridge.broadcast(CLUSTER_STATE_SYNC_CHANNEL, { clusterId, state });
  // The connected cluster changed, so the catalog's phases did too.
  broadcastCatalog(bridge, kube);

  console.log(
    `[freelens-web] activated ${clusterId}: ${state.resourcesToShow.length} resource types, ` +
      `${allowedNamespaces.length} namespaces`,
  );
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
    const entities = catalogEntities(kube);

    console.log(`[freelens-web] catalog requested: ${entities.length} clusters`);
    ctx.send(CATALOG_ITEMS_CHANNEL, entities);
  });

  // Cluster activation, the real channel the renderer's cluster view requests.
  bridge.onRequest(ACTIVATE_CLUSTER_CHANNEL, async (payload) => {
    const clusterId = (payload as { clusterId?: string } | undefined)?.clusterId;

    if (!clusterId) {
      throw new Error(`"${ACTIVATE_CLUSTER_CHANNEL}" needs a clusterId`);
    }

    await activateCluster(bridge, kube, clusterId);
  });

  bridge.onRequest(DEACTIVATE_CLUSTER_CHANNEL, (payload) => {
    const clusterId =
      typeof payload === "string" ? payload : (payload as { clusterId?: string } | undefined)?.clusterId;

    if (!clusterId) return;

    clusterStates.set(clusterId, disconnectedState);
    bridge.broadcast(CLUSTER_STATE_SYNC_CHANNEL, { clusterId, state: disconnectedState });
  });

  bridge.onRequest(INITIAL_IMPORTED_THEMES_CHANNEL, () => ({ themes: [], invalidFiles: [] }));

  // `undefined` is "nothing newer than what is running". The web app is served
  // by this backend, so there is no release for the user to install.
  bridge.onRequest(GET_LATEST_VERSION_CHANNEL, () => undefined);

  bridge.onRequest(INITIAL_SYSTEM_THEME_TYPE_CHANNEL, () => "dark");

  // Whatever has been activated so far; the renderer asks once at frame start.
  bridge.onRequest(INITIAL_CLUSTER_STATES_CHANNEL, () =>
    [...clusterStates].map(([clusterId, state]) => ({ clusterId, state })),
  );
}

/**
 * Push the current catalog to every connected renderer. Called when the
 * kubeconfig's contexts change on the main side (e.g. after switching context),
 * which is the reaction the Electron main runs on its entity registry.
 */
export function broadcastCatalog(bridge: WsBridge, kube: KubeClients): void {
  bridge.broadcast(CATALOG_ITEMS_CHANNEL, catalogEntities(kube));
}
