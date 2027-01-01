/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { readExtensionDirectoryManifestChannel } from "../common/install-channels";
import readExtensionDirectoryManifestInjectable from "./read-directory-manifest.injectable";

const handleReadExtensionDirectoryManifestInjectable = getRequestChannelListenerInjectable({
  id: "handle-read-extension-directory-manifest",
  channel: readExtensionDirectoryManifestChannel,
  getHandler: (di) => di.inject(readExtensionDirectoryManifestInjectable),
});

export default handleReadExtensionDirectoryManifestInjectable;
