/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import asyncFn from "@async-fn/vitest";
import { registerFeature } from "@freelensapp/feature-core";
import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { createContainer, DiContainer } from "@ogre-tools/injectable";
import { beforeEach, describe, expect, it } from "vitest";
import { messagingFeatureForRenderer } from "../feature";
import invokeIpcInjectable from "./invoke-ipc.injectable";

import type { RequestChannel } from "@freelensapp/messaging";

import type { AsyncFnMock } from "@async-fn/vitest";

describe("request-from-channel", () => {
  let di: DiContainer;
  let invokeIpcMock: AsyncFnMock<() => Promise<number>>;

  beforeEach(() => {
    di = createContainer("irrelevant");

    registerFeature(di, messagingFeatureForRenderer);

    invokeIpcMock = asyncFn();
    di.override(invokeIpcInjectable, () => invokeIpcMock);
  });

  describe("when called", () => {
    let actualPromise: Promise<number>;

    beforeEach(() => {
      const requestFromChannel = di.inject(requestFromChannelInjectionToken);

      const someChannel: RequestChannel<string, number> = {
        id: "some-channel-id",
      };

      actualPromise = requestFromChannel(someChannel, "some-request-payload");
    });

    it("invokes ipcRenderer of Electron", () => {
      expect(invokeIpcMock).toHaveBeenCalledWith("some-channel-id", "some-request-payload");
    });

    it("when invoke resolves with response, resolves with said response", async () => {
      await invokeIpcMock.resolve(42);

      expect(await actualPromise).toBe(42);
    });
  });
});
