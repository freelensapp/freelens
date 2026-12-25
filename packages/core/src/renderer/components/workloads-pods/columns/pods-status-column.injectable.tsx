/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { podListLayoutColumnInjectionToken } from "@freelensapp/list-layout";
import { getInjectable } from "@ogre-tools/injectable";
import { kebabCase } from "es-toolkit";
import { COLUMN_PRIORITY } from "./column-priority";

const columnId = "status";

// Init:<completed>/<total> keeps the color of the Pending phase it replaces.
const statusClassName = (message: string) => (/^Init:\d+\/\d+$/.test(message) ? "pending" : kebabCase(message));

export const podsStatusColumnInjectable = getInjectable({
  id: "pods-status-column",
  instantiate: () => ({
    id: columnId,
    kind: "Pod",
    apiVersion: "v1",
    priority: COLUMN_PRIORITY.STATUS,
    content: (pod) => {
      const message = pod.getStatusMessage();

      return {
        title: (
          <span className="truncate" title={message}>
            {message}
          </span>
        ),
        className: statusClassName(message),
      };
    },
    header: { title: "Status", className: "status", sortBy: columnId, id: columnId },
    sortingCallBack: (pod) => pod.getStatusMessage(),
    searchFilter: (pod) => pod.getStatusMessage(),
  }),
  injectionToken: podListLayoutColumnInjectionToken,
});
