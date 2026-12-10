/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import { closeIpcFileLoggerChannel } from "../common/ipc-file-logger-channel";
import frameLogFilesInjectable from "./frame-log-files.injectable";

const closeIpcFileLoggingListenerInjectable = getMessageChannelListenerInjectable({
  id: "close-ipc-file-logging",
  channel: closeIpcFileLoggerChannel,
  getHandler: (di) => {
    const frameLogFiles = di.inject(frameLogFilesInjectable);

    return (_, sender) => frameLogFiles.close(sender);
  },
});

export default closeIpcFileLoggingListenerInjectable;
