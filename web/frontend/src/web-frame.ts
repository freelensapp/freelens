/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) Maifee Ul Asad. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Which frame this page is: the root frame (catalog, welcome) or one cluster's
// frame. The Electron app puts every cluster's renderer in its own iframe,
// whose host names the cluster, so the path is free for the router. A browser
// tab is the web app's equivalent of that frame: `?cluster=<id>` enters the
// frame of that cluster and the choice is kept for the tab, so the real router
// owns the path and a reload of /pods stays in the same cluster. `?cluster=`
// with no value leaves the frame and goes back to the root one.

const FRAME_CLUSTER_KEY = "freelens-web:frame-cluster";

function readSessionStorage(key: string): string | undefined {
  try {
    return globalThis.sessionStorage?.getItem(key) ?? undefined;
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the frame
    // then lasts for this page load only.
    return undefined;
  }
}

function writeSessionStorage(key: string, value: string | undefined): void {
  try {
    if (value === undefined) {
      globalThis.sessionStorage?.removeItem(key);
    } else {
      globalThis.sessionStorage?.setItem(key, value);
    }
  } catch {
    /* see readSessionStorage */
  }
}

/** The cluster whose frame this page is, or undefined in the root frame. */
export function getFrameClusterId(): string | undefined {
  const query = new URLSearchParams(globalThis.location?.search ?? "");

  if (query.has("cluster")) {
    const requested = query.get("cluster") || undefined;

    writeSessionStorage(FRAME_CLUSTER_KEY, requested);

    return requested;
  }

  return readSessionStorage(FRAME_CLUSTER_KEY);
}
