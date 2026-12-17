/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { podListLayoutColumnInjectionToken } from "@freelensapp/list-layout";
import { getInjectable } from "@ogre-tools/injectable";
import { kebabCase } from "es-toolkit";
import { getPodStatusMessage } from "../get-pod-status-message";
import { COLUMN_PRIORITY } from "./column-priority";

const columnId = "status";

export const podsStatusColumnInjectable = getInjectable({
  id: "pods-status-column",
  instantiate: () => ({
    id: columnId,
    kind: "Pod",
    apiVersion: "v1",
    priority: COLUMN_PRIORITY.STATUS,
    content: (pod) => {
      const statusMessage = getPodStatusMessage(pod);

      return {
        title: statusMessage,
        className: kebabCase(statusMessage),
      };
    },
    header: { title: "Status", className: "status", sortBy: columnId, id: columnId },
    sortingCallBack: (pod) => getPodStatusMessage(pod),
    searchFilter: (pod) => getPodStatusMessage(pod),
  }),
  injectionToken: podListLayoutColumnInjectionToken,
});
