/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import { action } from "mobx";
import topBarStateInjectable from "../../../../renderer/components/layout/top-bar/state.injectable";
import { windowHistoryStateChannel } from "../common/channels";

const windowHistoryStateListenerInjectable = getMessageChannelListenerInjectable({
  id: "renderer",
  channel: windowHistoryStateChannel,

  getHandler: (di) => {
    const state = di.inject(topBarStateInjectable);

    return action(({ canGoBack, canGoForward }) => {
      state.prevEnabled = canGoBack;
      state.nextEnabled = canGoForward;
    });
  },
});

export default windowHistoryStateListenerInjectable;
