/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { MessageChannel } from "@freelensapp/messaging";

/**
 * A line of the log file of a frame. The frame does not name the file: main
 * writes the line to the file of the frame that sent it.
 */
export interface IpcFileLogEntry {
  level: string;
  message: string;
  internalMessage: string;
}

export type IpcFileLoggerChannel = MessageChannel<IpcFileLogEntry>;

export const ipcFileLoggerChannel: IpcFileLoggerChannel = {
  id: "ipc-file-logger-channel",
};

/**
 * Closes the log file of the frame that sends it.
 */
export const closeIpcFileLoggerChannel: MessageChannel<void> = {
  id: "close-ipc-file-logger-channel",
};
