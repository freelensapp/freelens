/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { logInfoInjectionToken } from "@freelensapp/logger";
import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../renderer/getDiForUnitTesting";
import rendererLogBackendInjectable from "../../../renderer/logger/renderer-log-backend.injectable";
import closeRendererLogFileInjectable from "./close-renderer-log-file.injectable";
import rendererLogFileIdInjectable from "./renderer-log-file-id.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

describe("close renderer file logging", () => {
  let di: DiContainer;
  let sendIpcMock: Mock;

  beforeEach(() => {
    di = getDiForUnitTesting();
    sendIpcMock = vi.fn();

    di.unoverride(rendererLogBackendInjectable);
    di.override(sendMessageToChannelInjectionToken, () => sendIpcMock);
    di.override(rendererLogFileIdInjectable, () => "some-log-id");
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the close message once, and nothing to the closed file after it", () => {
    const closeLog = di.inject(closeRendererLogFileInjectable);
    const logInfo = di.inject(logInfoInjectionToken);

    logInfo("before closing");
    closeLog();
    logInfo("after closing");
    closeLog();

    expect(sendIpcMock.mock.calls.map(([channel]) => channel.id)).toEqual([
      "ipc-file-logger-channel",
      "close-ipc-file-logger-channel",
    ]);
    expect(sendIpcMock).toHaveBeenLastCalledWith({ id: "close-ipc-file-logger-channel" }, "some-log-id");
  });

  it("keeps logging to the console after closing", () => {
    di.inject(closeRendererLogFileInjectable)();
    di.inject(logInfoInjectionToken)("after closing");

    expect(console.info).toHaveBeenCalledWith("after closing");
  });
});
