/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { registerFeature } from "@freelensapp/feature-core";
import { getSyncRequestChannel } from "@freelensapp/messaging";
import { createContainer } from "@ogre-tools/injectable";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messagingFeatureForMain } from "../feature";
import ipcMainInjectable from "../ipc-main/ipc-main.injectable";
import enlistSyncRequestChannelListenerInjectable from "./enlist-sync-request-channel-listener.injectable";

import type { EnlistSyncRequestChannelListener } from "@freelensapp/messaging";

import type { IpcMain, IpcMainEvent } from "electron";
import type { Mock } from "vitest";

const someChannel = getSyncRequestChannel<string, string>("some-channel-id");

describe("enlist sync request channel listener in main", () => {
  let enlistSyncRequestChannelListener: EnlistSyncRequestChannelListener;
  let onMock: Mock;
  let offMock: Mock;

  beforeEach(() => {
    const di = createContainer("irrelevant");

    registerFeature(di, messagingFeatureForMain);

    onMock = vi.fn();
    offMock = vi.fn();

    di.override(ipcMainInjectable, () => ({ on: onMock, off: offMock }) as unknown as IpcMain);

    enlistSyncRequestChannelListener = di.inject(enlistSyncRequestChannelListenerInjectable);
  });

  describe("when a listener is enlisted", () => {
    let handlerMock: Mock<(request: string) => string>;
    let disposer: () => void;
    let nativeCallback: (event: IpcMainEvent, request: unknown) => void;

    beforeEach(() => {
      handlerMock = vi.fn((request: string) => `answer to ${request}`);

      disposer = enlistSyncRequestChannelListener({
        id: "some-listener",
        channel: someChannel,
        handler: handlerMock,
      });

      nativeCallback = onMock.mock.calls[0][1];
    });

    it("listens with ipcMain.on, which sendSync of every frame reaches", () => {
      expect(onMock).toHaveBeenCalledWith("some-channel-id", expect.any(Function));
    });

    it("sets the answer of the handler as the return value of the event", () => {
      const event = {} as IpcMainEvent;

      nativeCallback(event, "some-request");

      expect(handlerMock).toHaveBeenCalledWith("some-request");
      expect(event.returnValue).toEqual({ status: "answered", response: "answer to some-request" });
    });

    it("sets the message of an error the handler throws as the return value, so the frame does not wait forever", () => {
      handlerMock.mockImplementation(() => {
        throw new Error("some-error");
      });

      const event = {} as IpcMainEvent;

      nativeCallback(event, "some-request");

      expect(event.returnValue).toEqual({ status: "failed", error: "some-error" });
    });

    it("sets a value thrown that is not an error as the message", () => {
      handlerMock.mockImplementation(() => {
        throw "some-thrown-value";
      });

      const event = {} as IpcMainEvent;

      nativeCallback(event, "some-request");

      expect(event.returnValue).toEqual({ status: "failed", error: "some-thrown-value" });
    });

    it("stops listening when disposed", () => {
      disposer();

      expect(offMock).toHaveBeenCalledWith("some-channel-id", nativeCallback);
    });
  });
});
