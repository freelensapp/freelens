/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { startApplicationInjectionToken } from "@freelensapp/application";
import { registerFeature } from "@freelensapp/feature-core";
import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { createContainer, DiContainer } from "@ogre-tools/injectable";
import { registerMobX } from "@ogre-tools/injectable-extension-for-mobx";
import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { frameCommunicationAdminChannel } from "./allow-communication-to-iframe.injectable";
import { messagingFeatureForRenderer } from "./feature";
import ipcRendererInjectable from "./ipc/ipc-renderer.injectable";

import type { Mock } from "vitest";

describe("allow communication to iframe", () => {
  let di: DiContainer;
  let sendMessageToChannelMock: Mock;

  beforeEach(() => {
    di = createContainer("irrelevant");

    registerMobX(di);

    runInAction(() => {
      registerFeature(di, messagingFeatureForRenderer);
    });

    di.override(ipcRendererInjectable, () => ({ on: () => {} }) as unknown);

    sendMessageToChannelMock = vi.fn();
    di.override(sendMessageToChannelInjectionToken, () => sendMessageToChannelMock);
  });

  it("when application starts, sends message to communication channel to register the frame ID and process ID for further usage", async () => {
    await di.inject(startApplicationInjectionToken)();

    expect(sendMessageToChannelMock).toHaveBeenCalledWith(frameCommunicationAdminChannel);
  });
});
