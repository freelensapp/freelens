/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { registerFeature } from "@freelensapp/feature-core";
import { getSyncRequestChannel, requestFromChannelSyncInjectionToken } from "@freelensapp/messaging";
import { createContainer } from "@ogre-tools/injectable";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messagingFeatureForRenderer } from "../feature";
import ipcRendererInjectable from "../ipc/ipc-renderer.injectable";

import type { RequestFromChannelSync } from "@freelensapp/messaging";

import type { IpcRenderer } from "electron";
import type { Mock } from "vitest";

const someChannel = getSyncRequestChannel<string, string>("some-channel-id");

describe("request from channel sync in renderer", () => {
  let requestFromChannelSync: RequestFromChannelSync;
  let sendSyncMock: Mock;

  beforeEach(() => {
    const di = createContainer("irrelevant");

    registerFeature(di, messagingFeatureForRenderer);

    sendSyncMock = vi.fn();
    di.override(ipcRendererInjectable, () => ({ sendSync: sendSyncMock }) as unknown as IpcRenderer);

    requestFromChannelSync = di.inject(requestFromChannelSyncInjectionToken);
  });

  it("asks with sendSync on the id of the channel, and returns the answer", () => {
    sendSyncMock.mockReturnValue({ status: "answered", response: "some-answer" });

    expect(requestFromChannelSync(someChannel, "some-request")).toBe("some-answer");
    expect(sendSyncMock).toHaveBeenCalledWith("some-channel-id", "some-request");
  });

  it("throws the message of an error of the listener in main", () => {
    sendSyncMock.mockReturnValue({ status: "failed", error: "some-error" });

    expect(() => requestFromChannelSync(someChannel, "some-request")).toThrow("some-error");
  });

  it("throws when no listener in main answered, which Electron returns as undefined", () => {
    sendSyncMock.mockReturnValue(undefined);

    expect(() => requestFromChannelSync(someChannel, "some-request")).toThrow(
      'Main has no listener that answers the synchronous channel "some-channel-id"',
    );
  });
});
