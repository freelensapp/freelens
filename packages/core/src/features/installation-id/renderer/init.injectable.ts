/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectablesForInitializable } from "../../../common/initializable-state/create";
import { beforeFrameStartsSecondInjectionToken } from "../../../renderer/before-frame-starts/tokens";
import { installationIdChannel, installationIdInitializable } from "../common/token";

export const {
  stateInjectable: installationIdStateInjectable,
  initializationInjectable: installationIdInitializationInjectable,
} = getInjectablesForInitializable({
  token: installationIdInitializable,
  phase: beforeFrameStartsSecondInjectionToken,
  init: async (di) => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return requestFromChannel(installationIdChannel);
  },
});
