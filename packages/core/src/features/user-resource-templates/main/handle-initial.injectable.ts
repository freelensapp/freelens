/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { initialUserResourceTemplatesChannel } from "../common/channels";
import groupedUserResourceTemplatesInjectable from "./grouped-user-templates.injectable";
import startUserResourceTemplatesInjectable from "./start-user-templates.injectable";

const initialUserResourceTemplatesListenerInjectable = getRequestChannelListenerInjectable({
  id: "initial-user-resource-templates-listener",
  channel: initialUserResourceTemplatesChannel,
  getHandler: (di) => {
    const start = di.inject(startUserResourceTemplatesInjectable);
    const grouped = di.inject(groupedUserResourceTemplatesInjectable);

    return () => {
      start();

      return grouped.get();
    };
  },
});

export default initialUserResourceTemplatesListenerInjectable;
