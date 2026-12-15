/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ClusterId } from "../../../../common/cluster-types";
import type { FrameHistoryReport, HistoryButtonsState } from "../common/channels";

const disabled: HistoryButtonsState = { canGoBack: false, canGoForward: false };

/**
 * Decides which frame back and forward act on.
 *
 * While the root frame shows a cluster, they act on that cluster's frame and
 * nothing else; when it shows a page of its own, on the root frame. A cluster
 * whose frame has not reported yet has both disabled.
 */
export class WindowHistory {
  private shownClusterId: ClusterId | null = null;
  private rootState: HistoryButtonsState = disabled;
  private readonly clusterStates = new Map<ClusterId, HistoryButtonsState>();

  report({ clusterId, shownClusterId, canGoBack, canGoForward }: FrameHistoryReport): void {
    if (clusterId === null) {
      this.rootState = { canGoBack, canGoForward };
      this.shownClusterId = shownClusterId;
    } else {
      this.clusterStates.set(clusterId, { canGoBack, canGoForward });
    }
  }

  forgetCluster(clusterId: ClusterId): void {
    this.clusterStates.delete(clusterId);
  }

  /**
   * The frame that back and forward act on: a cluster, or `null` for the root frame.
   */
  get target(): ClusterId | null {
    return this.shownClusterId;
  }

  get state(): HistoryButtonsState {
    const state = this.shownClusterId === null ? this.rootState : this.clusterStates.get(this.shownClusterId);

    return { ...(state ?? disabled) };
  }
}
