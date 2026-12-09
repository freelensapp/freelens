/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { prefixedLoggerInjectable } from "@freelensapp/logger";
import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { computed, runInAction } from "mobx";
import { initialUserResourceTemplatesChannel } from "../../../../features/user-resource-templates/common/channels";
import userResourceTemplatesStateInjectable from "../../../../features/user-resource-templates/renderer/user-templates-state.injectable";

/**
 * The templates of `~/.freelens/templates`, which the main process waits for, watches and reads.
 * The first injection asks main for them, which starts the watching there; every change after that
 * comes as a message.
 */
const userCreateResourceTemplatesInjectable = getInjectable({
  id: "user-create-resource-templates",
  instantiate: (di) => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);
    const state = di.inject(userResourceTemplatesStateInjectable);
    const logger = di.inject(prefixedLoggerInjectable, "USER-CREATE-RESOURCE-TEMPLATES");
    const before = state.get();

    requestFromChannel(initialUserResourceTemplatesChannel)
      .then((templates) => {
        // A message that came in the meantime is at least as new as the answer.
        if (state.get() === before) {
          runInAction(() => state.set(templates));
        }
      })
      .catch((error) => logger.warn("encountered error while asking for the user templates", error));

    return computed(() => state.get());
  },
});

export default userCreateResourceTemplatesInjectable;
