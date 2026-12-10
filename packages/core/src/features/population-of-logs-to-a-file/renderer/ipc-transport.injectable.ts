/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { formatLogLine } from "../../../common/logger/format-log-line";
import { rendererLogSinkInjectionToken } from "../../../renderer/logger/log-sink-injection-token";
import { closeIpcFileLoggerChannel, ipcFileLoggerChannel } from "../common/ipc-file-logger-channel";
import rendererLogFileIdInjectable from "./renderer-log-file-id.injectable";

import type { RendererLogSink } from "../../../renderer/logger/log-sink-injection-token";

export interface IpcLogSink extends RendererLogSink {
  /**
   * Tells main to close the log file of the frame. Nothing is sent to main
   * after it, not even a second close.
   */
  close(): void;
}

/**
 * Sends each entry to main, which writes it to the log file of the frame. The
 * frame builds the whole line, with the timestamp of the log call, and main
 * writes it as it is.
 */
const ipcLogTransportInjectable = getInjectable({
  id: "renderer-file-logger-transport",
  instantiate: (di): IpcLogSink => {
    const messageToChannel = di.inject(sendMessageToChannelInjectionToken);
    const fileId = di.inject(rendererLogFileIdInjectable);
    let closed = false;

    return {
      write: (entry) => {
        if (closed) {
          return;
        }

        const { message, line } = formatLogLine(entry);

        messageToChannel(ipcFileLoggerChannel, {
          fileId,
          entry: {
            level: entry.level,
            message,
            internalMessage: line,
          },
        });
      },
      close: () => {
        if (closed) {
          return;
        }

        closed = true;
        messageToChannel(closeIpcFileLoggerChannel, fileId);
      },
    };
  },
  injectionToken: rendererLogSinkInjectionToken,
});

export default ipcLogTransportInjectable;
