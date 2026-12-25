/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import assert from "node:assert";
import { onceDefined } from "@freelensapp/utilities";
import { action, autorun, observable, when } from "mobx";
import { getClusterFrameUrl } from "../../../common/utils";
import { clusterFrameFocusMessage } from "./split-view/focus-message";

import type { Logger } from "@freelensapp/logger";
import type { Disposer } from "@freelensapp/utilities";

import type { IObservableArray } from "mobx";

import type { ClusterId } from "../../../common/cluster-types";
import type { GetClusterById } from "../../../features/cluster/storage/common/get-by-id.injectable";

export interface LensView {
  isLoaded: boolean;
  frame: HTMLIFrameElement;
}

interface Dependencies {
  readonly logger: Logger;
  getClusterById: GetClusterById;
  emitClusterVisibility: (clusterId: ClusterId | null) => void;
  readonly splitClusterIds: IObservableArray<ClusterId>;
  navigateToClusterView: (clusterId: ClusterId) => void;
}

export class ClusterFrameHandler {
  private readonly views = observable.map<string, LensView>();
  private readonly visibleCluster = observable.box<ClusterId | null>(null);

  constructor(protected readonly dependencies: Dependencies) {
    autorun(() => this.layoutViews());
    window.addEventListener("message", (event) => this.focusPaneOf(event));
  }

  get visibleClusterId(): ClusterId | null {
    return this.visibleCluster.get();
  }

  public hasLoadedView(clusterId: string): boolean {
    return Boolean(this.views.get(clusterId)?.isLoaded);
  }

  @action
  public initView(clusterId: ClusterId) {
    const cluster = this.dependencies.getClusterById(clusterId);

    if (!cluster) {
      this.dependencies.logger.warn(`[LENS-VIEW]: not initializing view; unknown clusterId="${clusterId}"`);

      return;
    }

    const parentElem = document.getElementById("lens-views");

    assert(parentElem, "DOM with #lens-views must be present");

    if (this.views.has(clusterId)) {
      return;
    }

    this.dependencies.logger.info(`[LENS-VIEW]: init dashboard, clusterId=${clusterId}`);
    const iframe = document.createElement("iframe");

    iframe.id = `cluster-frame-${cluster.id}`;
    iframe.name = cluster.contextName.get();
    iframe.setAttribute("src", getClusterFrameUrl(clusterId));
    iframe.setAttribute("allow", "clipboard-read; clipboard-write");
    iframe.addEventListener(
      "load",
      action(() => {
        this.dependencies.logger.info(`[LENS-VIEW]: frame for clusterId=${clusterId} has loaded`);
        const view = this.views.get(clusterId);

        assert(view, `view for ${clusterId} MUST still exist here`);
        view.isLoaded = true;
      }),
      { once: true },
    );
    this.views.set(clusterId, { frame: iframe, isLoaded: false });
    parentElem.appendChild(iframe);

    this.dependencies.logger.info(`[LENS-VIEW]: waiting cluster to be ready, clusterId=${clusterId}`);

    const dispose = when(
      () => cluster.ready.get(),
      () => this.dependencies.logger.info(`[LENS-VIEW]: cluster is ready, clusterId=${clusterId}`),
    );

    when(
      // cluster.disconnect is set to `false` when the cluster starts to connect
      () => !cluster.disconnected.get(),
      () => {
        when(
          () => {
            const cluster = this.dependencies.getClusterById(clusterId);

            return Boolean(!cluster || (cluster.disconnected.get() && this.views.get(clusterId)?.isLoaded));
          },
          () => {
            this.dependencies.logger.info(`[LENS-VIEW]: remove dashboard, clusterId=${clusterId}`);
            this.views.delete(clusterId);

            // Must only remove iframe from DOM after it unloads old code. Else it crashes
            iframe.addEventListener("load", () => parentElem.removeChild(iframe), {
              once: true,
            });

            // This causes the old code to be unloaded.
            iframe.setAttribute("src", "");

            dispose();
          },
        );
      },
    );
  }

  private prevVisibleClusterChange?: Disposer;

  public setVisibleCluster(clusterId: ClusterId | null): void {
    // Clear the previous when ASAP
    this.prevVisibleClusterChange?.();

    this.dependencies.logger.info(`[LENS-VIEW]: refreshing iframe views, visible cluster id=${clusterId}`);
    this.dependencies.emitClusterVisibility(null);
    this.visibleCluster.set(clusterId);

    if (clusterId) {
      this.prevVisibleClusterChange = onceDefined(
        () => (this.isShowable(clusterId) ? this.views.get(clusterId) : undefined),
        (view: LensView) => {
          this.dependencies.logger.info(`[LENS-VIEW]: cluster id=${clusterId} should now be visible`);
          view.frame.focus();
          this.dependencies.emitClusterVisibility(clusterId);
        },
      );
    }
  }

  private isShowable(clusterId: ClusterId): boolean {
    const cluster = this.dependencies.getClusterById(clusterId);

    return Boolean(cluster?.available.get() && cluster.ready.get() && this.views.get(clusterId)?.isLoaded);
  }

  /**
   * The panes on screen: every split cluster while the visible cluster is one of them,
   * else the visible cluster alone.
   */
  private visiblePanes(): ClusterId[] {
    const visible = this.visibleCluster.get();
    const split = this.dependencies.splitClusterIds;

    if (!visible) {
      return [];
    }

    return split.includes(visible) ? split.slice() : [visible];
  }

  private layoutViews() {
    const panes = this.visiblePanes();
    const isSplit = panes.length > 1;
    const container = document.getElementById("lens-views");

    container?.classList.toggle("split", isSplit);

    for (const [clusterId, { frame }] of this.views) {
      const index = panes.indexOf(clusterId);

      frame.classList.toggle("hidden", index < 0 || !this.isShowable(clusterId));
      frame.classList.toggle("split-pane", isSplit && index >= 0);
      frame.classList.toggle("focused", isSplit && clusterId === this.visibleCluster.get());
      frame.style.order = index >= 0 ? String(index) : "";
    }
  }

  private focusPaneOf(event: MessageEvent) {
    if (event.data !== clusterFrameFocusMessage) {
      return;
    }

    const panes = this.visiblePanes();
    const clusterId = panes.find((id) => this.views.get(id)?.frame.contentWindow === event.source);

    if (clusterId && clusterId !== this.visibleCluster.get()) {
      this.dependencies.navigateToClusterView(clusterId);
    }
  }

  public clearVisibleCluster() {
    this.setVisibleCluster(null);
  }
}
