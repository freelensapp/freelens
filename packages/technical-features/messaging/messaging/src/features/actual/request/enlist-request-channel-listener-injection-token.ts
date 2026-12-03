/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { Disposer } from "@freelensapp/utilities";

import type { RequestChannel, RequestChannelListener } from "./request-channel-listener-injection-token";

export type EnlistRequestChannelListener = <Request, Response>(
  listener: RequestChannelListener<RequestChannel<Request, Response>>,
) => Disposer;

export const enlistRequestChannelListenerInjectionToken = getInjectionToken<EnlistRequestChannelListener>({
  id: "listening-to-a-request-channel",
});
