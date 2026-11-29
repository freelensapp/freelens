/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { Disposer } from "@freelensapp/utilities";

import type { MessageChannel, MessageChannelListener } from "./message-channel-listener-injection-token";

export type EnlistMessageChannelListener = <T>(listener: MessageChannelListener<MessageChannel<T>>) => Disposer;

export const enlistMessageChannelListenerInjectionToken = getInjectionToken<EnlistMessageChannelListener>({
  id: "listening-to-a-message-channel",
});
