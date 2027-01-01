/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { Result } from "@freelensapp/utilities";

import type { ClusterId } from "../../../common/cluster-types";

/**
 * Which local storage a frame means: the one of the root frame, or the one of
 * the frame of a cluster. Main turns it into the file, so a frame never names
 * a path.
 */
export type FrameLocalStorage = { type: "app" } | { type: "cluster"; clusterId: ClusterId };

export type FrameLocalStorageState = Record<string, unknown>;

/**
 * Read the state of a local storage. A file that is missing or is not JSON
 * reads as an empty state. A failure means main refused the storage, such as
 * a cluster it does not know.
 */
export const readFrameLocalStorageChannel = getRequestChannel<
  FrameLocalStorage,
  Result<FrameLocalStorageState, string>
>("read-frame-local-storage");

export interface WriteFrameLocalStorageRequest {
  storage: FrameLocalStorage;
  state: FrameLocalStorageState;
}

/**
 * Replace the state of a local storage. Main writes the requests of one
 * storage one after another, in the order they arrive.
 */
export const writeFrameLocalStorageChannel = getRequestChannel<WriteFrameLocalStorageRequest, Result<void, string>>(
  "write-frame-local-storage",
);

export const describeFrameLocalStorage = (storage: FrameLocalStorage) =>
  storage.type === "app" ? "the application" : `the cluster ${storage.clusterId}`;
