/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { Pod } from "@freelensapp/kube-object";

/**
 * The status of a Pod as the Pod list and details show it: `Pod.getStatusMessage()`, except that a
 * pending Pod the scheduler holds back for its scheduling gates is `SchedulingGated`, as `kubectl
 * get pods` shows it. `Pod.getStatusMessage()` stays as it is, because extensions can call it.
 */
export function getPodStatusMessage(pod: Pod): string {
  const message = pod.getStatusMessage();

  if (message === "Pending" && pod.isSchedulingGated()) {
    return "SchedulingGated";
  }

  return message;
}
