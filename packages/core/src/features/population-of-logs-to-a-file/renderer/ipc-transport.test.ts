/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../renderer/getDiForUnitTesting";
import ipcLogTransportInjectable from "./ipc-transport.injectable";
import rendererLogFileIdInjectable from "./renderer-log-file-id.injectable";

import type { Mock } from "vitest";

import type { IpcLogSink } from "./ipc-transport.injectable";

describe("renderer log sink through ipc", () => {
  let sendIpcMock: Mock;
  let sink: IpcLogSink;

  // The tests run with TZ=UTC
  const time = new Date("2026-12-10T13:05:03.123Z");

  beforeEach(() => {
    sendIpcMock = vi.fn();

    const di = getDiForUnitTesting();

    di.override(sendMessageToChannelInjectionToken, () => sendIpcMock);
    di.override(rendererLogFileIdInjectable, () => "some-log-id");
    sink = di.inject(ipcLogTransportInjectable);
  });

  it("sends the line the frame built, starting with the time of the log call", () => {
    sink.write({ time, level: "info", message: "some %s text", data: ["log", { a: 1 }] });

    expect(sendIpcMock).toHaveBeenCalledWith(
      { id: "ipc-file-logger-channel" },
      {
        entry: {
          level: "info",
          message: "some log text",
          internalMessage: '2026-12-10T13:05:03.123+00:00 info: some log text {"a":1}',
        },
        fileId: "some-log-id",
      },
    );
  });

  it("sends the entries in the order they were written", () => {
    sink.write({ time, level: "info", message: "first", data: [] });
    sink.write({ time, level: "warn", message: "second", data: [] });
    sink.write({ time, level: "error", message: "third", data: [] });

    expect(sendIpcMock.mock.calls.map(([, { entry }]) => entry.message)).toEqual(["first", "second", "third"]);
  });

  it("when closed, sends the close message once, and nothing after it", () => {
    sink.close();
    sink.write({ time, level: "info", message: "irrelevant", data: [] });
    sink.close();

    expect(sendIpcMock.mock.calls).toEqual([[{ id: "close-ipc-file-logger-channel" }, "some-log-id"]]);
  });
});
