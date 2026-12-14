/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { MessageChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../../common/cluster-types";

export type HistoryDirection = "back" | "forward";

export interface HistoryButtonsState {
  canGoBack: boolean;
  canGoForward: boolean;
}

/**
 * What a frame tells main about its own scoped history.
 */
export interface FrameHistoryReport extends HistoryButtonsState {
  /**
   * The cluster of the cluster frame that reports, or `null` for the root frame.
   */
  clusterId: ClusterId | null;

  /**
   * For the root frame, the cluster whose view it shows, or `null` when it
   * shows a page of its own. Always `null` for a cluster frame.
   */
  shownClusterId: ClusterId | null;
}

/**
 * A step of back or forward, addressed to the frame that moves.
 */
export interface FrameHistoryTraversal {
  direction: HistoryDirection;

  /**
   * The cluster of the cluster frame that moves, or `null` for the root frame.
   */
  clusterId: ClusterId | null;
}

/**
 * From every frame to main: the state of the frame's scoped history.
 */
export const frameHistoryStateChannel: MessageChannel<FrameHistoryReport> = {
  id: "frame-history-state",
};

/**
 * From the root frame to main: the user asked to go back or forward.
 */
export const historyTraversalRequestChannel: MessageChannel<HistoryDirection> = {
  id: "history-traversal-request",
};

/**
 * From main to every frame: the frame named in the message goes back or forward.
 */
export const frameHistoryTraverseChannel: MessageChannel<FrameHistoryTraversal> = {
  id: "frame-history-traverse",
};

/**
 * From main to every frame: whether back and forward are enabled for what the
 * window shows.
 */
export const windowHistoryStateChannel: MessageChannel<HistoryButtonsState> = {
  id: "window-history-state",
};
