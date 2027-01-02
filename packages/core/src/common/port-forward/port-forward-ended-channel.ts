/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { MessageChannel } from "@freelensapp/messaging";

export interface EndedPortForward {
  clusterId: string;
  kind: string;
  namespace: string;
  name: string;
  port: number;
}

/**
 * Sent by main to every frame when the kubectl process of a port-forward exits and nobody stopped it, for example
 * because the Pod behind it is gone.
 */
export const portForwardEndedChannel: MessageChannel<EndedPortForward> = {
  id: "port-forward-ended",
};
