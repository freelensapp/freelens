/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * The frame that sent a message, as Electron reports it to main.
 */
export interface LogSender {
  frameId: number;
  processId: number;
}

export const toSenderKey = ({ processId, frameId }: LogSender) => `${processId}:${frameId}`;
