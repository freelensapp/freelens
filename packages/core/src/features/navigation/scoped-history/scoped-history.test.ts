/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createMemoryHistory, createObservableHistory, createPath, matchPath } from "@freelensapp/routing";
import { beforeEach, describe, expect, it } from "vitest";
import { WindowHistory } from "./main/window-history";
import { ScopedHistory } from "./renderer/scoped-history";

import type { MemoryHistory, ObservableHistory } from "@freelensapp/routing";

import type { HistoryDirection } from "./common/channels";

interface Frame {
  clusterId: string | null;
  memoryHistory: MemoryHistory;
  history: ObservableHistory<unknown>;
  scopedHistory: ScopedHistory;
}

const matchClusterView = (pathname: string) =>
  matchPath<{ clusterId: string }>(pathname, { path: "/cluster/:clusterId" })?.params.clusterId ?? null;

/**
 * The root frame and two cluster frames of a window, wired to main as the
 * application wires them: each frame reports its scoped history, and back and
 * forward go to the frame main picks.
 */
describe("back and forward in a window with two clusters", () => {
  let windowHistory: WindowHistory;
  let root: Frame;
  let clusterA: Frame;
  let clusterB: Frame;

  const createFrame = (clusterId: string | null, initialPath: string): Frame => {
    const memoryHistory = createMemoryHistory({ initialEntries: [initialPath] });
    const history = createObservableHistory(memoryHistory);
    const isInScope =
      clusterId === null ? (location: { pathname: string }) => !matchClusterView(location.pathname) : () => true;

    return { clusterId, memoryHistory, history, scopedHistory: new ScopedHistory(history, isInScope) };
  };

  const report = () => {
    for (const frame of [root, clusterA, clusterB]) {
      windowHistory.report({
        clusterId: frame.clusterId,
        shownClusterId: frame.clusterId === null ? matchClusterView(frame.history.location.pathname) : null,
        canGoBack: frame.scopedHistory.canGoBack.get(),
        canGoForward: frame.scopedHistory.canGoForward.get(),
      });
    }
  };

  const navigate = (frame: Frame, path: string) => {
    frame.history.push(path);
    report();
  };

  const go = (direction: HistoryDirection) => {
    const target = windowHistory.target;
    const frame = [root, clusterA, clusterB].find((frame) => frame.clusterId === target);

    frame?.scopedHistory.go(direction);
    report();
  };

  const path = (frame: Frame) => createPath(frame.memoryHistory.location);

  beforeEach(() => {
    windowHistory = new WindowHistory();
    root = createFrame(null, "/catalog");
    clusterA = createFrame("cluster-a", "/overview");
    clusterB = createFrame("cluster-b", "/overview");
    report();

    navigate(root, "/cluster/cluster-a");
    navigate(clusterA, "/pods");
    navigate(clusterA, "/deployments");
    navigate(root, "/cluster/cluster-b");
    navigate(clusterB, "/nodes");
  });

  it("goes back in the cluster shown until its first page, without showing the other cluster", () => {
    expect(windowHistory.state).toEqual({ canGoBack: true, canGoForward: false });

    go("back");

    expect(path(clusterB)).toBe("/overview");
    expect(path(root)).toBe("/cluster/cluster-b");
    expect(windowHistory.state).toEqual({ canGoBack: false, canGoForward: true });

    go("back");

    expect(path(clusterB)).toBe("/overview");
    expect(path(root)).toBe("/cluster/cluster-b");
    expect(path(clusterA)).toBe("/deployments");
  });

  it("goes forward in the cluster shown until its last page", () => {
    go("back");
    go("forward");

    expect(path(clusterB)).toBe("/nodes");
    expect(windowHistory.state).toEqual({ canGoBack: true, canGoForward: false });

    go("forward");

    expect(path(clusterB)).toBe("/nodes");
    expect(path(root)).toBe("/cluster/cluster-b");
  });

  it("keeps the history of each cluster across switches between them", () => {
    go("back");
    navigate(root, "/cluster/cluster-a");

    expect(windowHistory.state).toEqual({ canGoBack: true, canGoForward: false });

    go("back");
    go("back");

    expect(path(clusterA)).toBe("/overview");
    expect(windowHistory.state).toEqual({ canGoBack: false, canGoForward: true });

    navigate(root, "/cluster/cluster-b");

    expect(path(clusterB)).toBe("/overview");
    expect(windowHistory.state).toEqual({ canGoBack: false, canGoForward: true });

    go("forward");

    expect(path(clusterB)).toBe("/nodes");
    expect(path(clusterA)).toBe("/overview");
  });

  it("does not go back from the catalog into a cluster", () => {
    navigate(root, "/catalog");

    expect(windowHistory.state).toEqual({ canGoBack: false, canGoForward: false });

    go("back");

    expect(path(root)).toBe("/catalog");
  });

  it("goes back through the pages of the root frame only, outside clusters", () => {
    navigate(root, "/preferences/app");
    navigate(root, "/welcome");

    go("back");
    expect(path(root)).toBe("/preferences/app");

    go("back");
    expect(path(root)).toBe("/catalog");
    expect(windowHistory.state).toEqual({ canGoBack: false, canGoForward: true });

    expect(path(clusterA)).toBe("/deployments");
    expect(path(clusterB)).toBe("/nodes");
  });

  it("disables both while the cluster shown has no frame yet", () => {
    navigate(root, "/cluster/cluster-c");

    expect(windowHistory.target).toBe("cluster-c");
    expect(windowHistory.state).toEqual({ canGoBack: false, canGoForward: false });
  });

  it("disables both for a cluster whose frame went away", () => {
    windowHistory.forgetCluster("cluster-b");

    expect(windowHistory.state).toEqual({ canGoBack: false, canGoForward: false });
  });
});
