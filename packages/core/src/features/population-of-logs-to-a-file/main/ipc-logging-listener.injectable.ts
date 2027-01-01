/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import { ipcFileLoggerChannel } from "../common/ipc-file-logger-channel";
import frameLogFilesInjectable from "./frame-log-files.injectable";

const ipcFileLoggingListenerInjectable = getMessageChannelListenerInjectable({
  id: "ipc-file-logging",
  channel: ipcFileLoggerChannel,
  getHandler: (di) => {
    const frameLogFiles = di.inject(frameLogFilesInjectable);

    return (entry, sender) => frameLogFiles.write(sender, entry);
  },
});

export default ipcFileLoggingListenerInjectable;
