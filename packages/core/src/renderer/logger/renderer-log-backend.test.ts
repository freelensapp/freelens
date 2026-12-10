/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { logDebugInjectionToken, logInfoInjectionToken, logSillyInjectionToken } from "@freelensapp/logger";
import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rendererLogFileIdInjectable from "../../features/population-of-logs-to-a-file/renderer/renderer-log-file-id.injectable";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import browserLoggerTransportInjectable from "./browser-transport.injectable";
import { rendererLogSinkInjectionToken } from "./log-sink-injection-token";
import rendererLogBackendInjectable from "./renderer-log-backend.injectable";

import type { LogFunction } from "@freelensapp/logger";

import type { DiContainer } from "@ogre-tools/injectable";

import type { RendererLogEntry } from "./log-sink-injection-token";

describe("the log backend of a frame", () => {
  let di: DiContainer;
  let entries: RendererLogEntry[];

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-10T13:05:03.123Z"), toFake: ["Date"] });
    di = getDiForUnitTesting();
    di.unoverride(rendererLogBackendInjectable);
    di.override(sendMessageToChannelInjectionToken, () => vi.fn());
    di.override(rendererLogFileIdInjectable, () => "some-log-id");
    vi.spyOn(console, "info").mockImplementation(() => {});
    entries = [];

    runInAction(() => {
      di.register(
        getInjectable({
          id: "some-sink",
          instantiate: () => ({ write: (entry: RendererLogEntry) => entries.push(entry) }),
          injectionToken: rendererLogSinkInjectionToken,
        }),
      );
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("writes info and above", () => {
    const backend = di.inject(rendererLogBackendInjectable);

    expect(["error", "warn", "info", "debug", "silly"].map((level) => backend.isLevelEnabled(level as any))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it("when logging, gives every sink the message, the data as given and the time of the call", () => {
    const data = { some: "data" };

    di.inject(logInfoInjectionToken)("some-message", data);

    expect(entries).toEqual([
      { time: new Date("2026-12-10T13:05:03.123Z"), level: "info", message: "some-message", data: [data] },
    ]);
    expect(entries[0].data[0]).toBe(data);
  });

  it("when logging below info, gives no sink anything, and does not touch the data", () => {
    const toJSON = vi.fn(() => "some-serialized-data");
    const logDebug: LogFunction = di.inject(logDebugInjectionToken);
    const logSilly: LogFunction = di.inject(logSillyInjectionToken);

    logDebug("some-message", { some: { toJSON } });
    logSilly("some-message", { some: { toJSON } });
    di.inject(rendererLogBackendInjectable).log("debug", "some-message", [{ some: { toJSON } }]);

    expect(entries).toEqual([]);
    expect(toJSON).not.toHaveBeenCalled();
  });

  it("gives the sinks the lines of a frame synchronously, in the order of the calls", () => {
    const logInfo = di.inject(logInfoInjectionToken);

    logInfo("first");
    expect(entries.map(({ message }) => message)).toEqual(["first"]);

    logInfo("second");
    logInfo("third");
    expect(entries.map(({ message }) => message)).toEqual(["first", "second", "third"]);
  });

  it("writes to the console sink", () => {
    expect(di.injectMany(rendererLogSinkInjectionToken)).toContain(di.inject(browserLoggerTransportInjectable));

    di.inject(logInfoInjectionToken)("some-message", 42);

    expect(console.info).toHaveBeenCalledWith("some-message", 42);
  });
});
