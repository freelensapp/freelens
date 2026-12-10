/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  enlistMessageChannelListenerStubInjectable,
  enlistRequestChannelListenerStubInjectable,
  enlistSyncRequestChannelListenerStubInjectable,
  requestFromChannelStubInjectable,
  requestFromChannelSyncStubInjectable,
  sendMessageToChannelStubInjectable,
} from "./test-doubles.injectable";

import type { DiContainerForInjection } from "@ogre-tools/injectable";

/**
 * Register all injectables in this directory
 */
export function registerInjectables(di: DiContainerForInjection): void {
  try {
    di.register(enlistMessageChannelListenerStubInjectable);
  } catch (e) {}

  try {
    di.register(enlistRequestChannelListenerStubInjectable);
  } catch (e) {}

  try {
    di.register(requestFromChannelStubInjectable);
  } catch (e) {}

  try {
    di.register(sendMessageToChannelStubInjectable);
  } catch (e) {}

  try {
    di.register(enlistSyncRequestChannelListenerStubInjectable);
  } catch (e) {}

  try {
    di.register(requestFromChannelSyncStubInjectable);
  } catch (e) {}
}
