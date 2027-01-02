/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClusterFrameHandler } from "../cluster-frame-handler";
import { clusterFrameFocusMessage } from "./focus-message";

import type { Logger } from "@freelensapp/logger";

import type { Cluster } from "../../../../common/cluster/cluster";

const fakeCluster = (id: string) =>
  ({
    id,
    contextName: observable.box(id),
    ready: observable.box(true),
    available: observable.box(true),
    disconnected: observable.box(false),
  }) as unknown as Cluster;

describe("cluster split view", () => {
  const clusters = new Map(["a", "b", "c"].map((id) => [id, fakeCluster(id)]));
  let handler: ClusterFrameHandler;
  let splitClusterIds: ReturnType<typeof observable.array<string>>;
  let navigateToClusterView: ReturnType<typeof vi.fn>;
  let container: HTMLDivElement;

  const frame = (id: string) => document.getElementById(`cluster-frame-${id}`) as HTMLIFrameElement;
  const shownIds = () =>
    [...container.querySelectorAll("iframe:not(.hidden)")].map((element) => element.id.replace("cluster-frame-", ""));

  beforeEach(() => {
    container = document.createElement("div");
    container.id = "lens-views";
    document.body.appendChild(container);

    splitClusterIds = observable.array<string>();
    navigateToClusterView = vi.fn();
    handler = new ClusterFrameHandler({
      logger: { info: vi.fn(), warn: vi.fn() } as unknown as Logger,
      getClusterById: (id) => clusters.get(id),
      emitClusterVisibility: vi.fn(),
      splitClusterIds,
      navigateToClusterView,
    });

    for (const id of clusters.keys()) {
      handler.initView(id);
      frame(id).dispatchEvent(new Event("load"));
    }
  });

  afterEach(() => {
    container.remove();
  });

  it("shows only the visible cluster when it is not split", () => {
    runInAction(() => splitClusterIds.replace(["a", "b"]));
    handler.setVisibleCluster("c");

    expect(shownIds()).toEqual(["c"]);
    expect(container.classList.contains("split")).toBe(false);
  });

  it("shows every split cluster as a pane, the visible one focused", () => {
    runInAction(() => splitClusterIds.replace(["a", "b"]));
    handler.setVisibleCluster("b");

    expect(shownIds()).toEqual(["a", "b"]);
    expect(container.classList.contains("split")).toBe(true);
    expect(frame("b").classList.contains("focused")).toBe(true);
    expect(frame("a").classList.contains("focused")).toBe(false);
  });

  it("hides every pane when no cluster is visible", () => {
    runInAction(() => splitClusterIds.replace(["a", "b"]));
    handler.setVisibleCluster("a");
    handler.clearVisibleCluster();

    expect(shownIds()).toEqual([]);
  });

  it("navigates to the pane whose frame was clicked", () => {
    runInAction(() => splitClusterIds.replace(["a", "b"]));
    handler.setVisibleCluster("a");

    window.dispatchEvent(
      new MessageEvent("message", { data: clusterFrameFocusMessage, source: frame("b").contentWindow }),
    );

    expect(navigateToClusterView).toHaveBeenCalledWith("b");
  });

  it("ignores a click message from a frame that is not a pane", () => {
    runInAction(() => splitClusterIds.replace(["a", "b"]));
    handler.setVisibleCluster("a");

    window.dispatchEvent(
      new MessageEvent("message", { data: clusterFrameFocusMessage, source: frame("c").contentWindow }),
    );

    expect(navigateToClusterView).not.toHaveBeenCalled();
  });
});
