/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { readExtensionFileChannel } from "../common/install-channels";
import readExtensionFileInjectable from "./read-extension-file.injectable";

const handleReadExtensionFileInjectable = getRequestChannelListenerInjectable({
  id: "handle-read-extension-file",
  channel: readExtensionFileChannel,
  getHandler: (di) => di.inject(readExtensionFileInjectable),
});

export default handleReadExtensionFileInjectable;
