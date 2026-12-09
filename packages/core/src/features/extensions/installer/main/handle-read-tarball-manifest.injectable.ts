/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { readExtensionTarballManifestChannel } from "../common/tarball-channels";
import readExtensionTarballManifestInjectable from "./read-tarball-manifest.injectable";

const handleReadExtensionTarballManifestInjectable = getRequestChannelListenerInjectable({
  id: "handle-read-extension-tarball-manifest",
  channel: readExtensionTarballManifestChannel,
  getHandler: (di) => di.inject(readExtensionTarballManifestInjectable),
});

export default handleReadExtensionTarballManifestInjectable;
