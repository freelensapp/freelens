/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { enlistMessageChannelListenerInjectionToken } from "../actual/message/enlist-message-channel-listener-injection-token";
import { sendMessageToChannelInjectionToken } from "../actual/message/message-to-channel-injection-token";
import { enlistRequestChannelListenerInjectionToken } from "../actual/request/enlist-request-channel-listener-injection-token";
import { requestFromChannelInjectionToken } from "../actual/request/request-from-channel-injection-token";
import {
  enlistSyncRequestChannelListenerInjectionToken,
  requestFromChannelSyncInjectionToken,
} from "../actual/sync-request/sync-request-channel";

export const sendMessageToChannelStubInjectable = getInjectable({
  id: "send-message-to-channel-stub",
  /* c8 ignore next */
  instantiate: () => () => {},
  injectionToken: sendMessageToChannelInjectionToken,
});

export const enlistMessageChannelListenerStubInjectable = getInjectable({
  id: "enlist-message-channel-listener-stub",
  instantiate: () => () => () => {},
  injectionToken: enlistMessageChannelListenerInjectionToken,
});

export const requestFromChannelStubInjectable = getInjectable({
  id: "request-from-channel-stub",
  /* c8 ignore next */
  instantiate: () => () => Promise.resolve(),
  injectionToken: requestFromChannelInjectionToken,
});

export const enlistRequestChannelListenerStubInjectable = getInjectable({
  id: "enlist-request-channel-listener-stub",
  instantiate: () => () => () => {},
  injectionToken: enlistRequestChannelListenerInjectionToken,
});

export const requestFromChannelSyncStubInjectable = getInjectable({
  id: "request-from-channel-sync-stub",
  /* c8 ignore next */
  instantiate: () => () => undefined as any,
  injectionToken: requestFromChannelSyncInjectionToken,
});

export const enlistSyncRequestChannelListenerStubInjectable = getInjectable({
  id: "enlist-sync-request-channel-listener-stub",
  instantiate: () => () => () => {},
  injectionToken: enlistSyncRequestChannelListenerInjectionToken,
});
