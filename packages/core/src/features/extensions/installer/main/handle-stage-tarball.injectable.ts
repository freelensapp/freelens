/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { stageExtensionTarballChannel } from "../common/install-channels";
import stageExtensionTarballInjectable from "./stage-tarball.injectable";

const handleStageExtensionTarballInjectable = getRequestChannelListenerInjectable({
  id: "handle-stage-extension-tarball",
  channel: stageExtensionTarballChannel,
  getHandler: (di) => di.inject(stageExtensionTarballInjectable),
});

export default handleStageExtensionTarballInjectable;
