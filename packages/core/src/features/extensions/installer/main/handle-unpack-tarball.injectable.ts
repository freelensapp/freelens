/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { unpackExtensionTarballChannel } from "../common/install-channels";
import unpackExtensionTarballInjectable from "./unpack-tarball.injectable";

const handleUnpackExtensionTarballInjectable = getRequestChannelListenerInjectable({
  id: "handle-unpack-extension-tarball",
  channel: unpackExtensionTarballChannel,
  getHandler: (di) => di.inject(unpackExtensionTarballInjectable),
});

export default handleUnpackExtensionTarballInjectable;
