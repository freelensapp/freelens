/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { activateInstalledBuildChannel } from "../common/install-channels";
import activateRequestedBuildInjectable from "./activate-requested-build.injectable";

const handleActivateInstalledBuildInjectable = getRequestChannelListenerInjectable({
  id: "handle-activate-installed-build",
  channel: activateInstalledBuildChannel,
  getHandler: (di) => di.inject(activateRequestedBuildInjectable),
});

export default handleActivateInstalledBuildInjectable;
