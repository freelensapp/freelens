/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { logDebugInjectionToken, logWarningInjectionToken } from "@freelensapp/logger";
import { noop } from "@freelensapp/utilities";
import { runInAction } from "mobx";
import { MESSAGE } from "triple-beam";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import clusterFramesInjectable from "../../common/cluster-frames.injectable";
import { formatLogTimestamp } from "../../common/logger/format-log-line";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";
import browserLoggerTransportInjectable from "../../renderer/logger/browser-transport.injectable";
import rendererLogBackendInjectable from "../../renderer/logger/renderer-log-backend.injectable";
import createIpcFileLoggerTransportInjectable from "./main/create-ipc-file-transport.injectable";
import isRootFrameInjectable from "./main/is-root-frame.injectable";
import closeRendererLogFileInjectable from "./renderer/close-renderer-log-file.injectable";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";
import type winston from "winston";

import type { ApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

describe("Population of logs to a file", () => {
  let builder: ApplicationBuilder;
  let windowDi: DiContainer;
  let logWarningInRenderer: (message: string, ...args: any) => void;
  let frameSpecificWinstonLogInMainMock: Mock;
  let frameSpecificCloseLogInMainMock: Mock;

  async function setUpTestApplication({ testFileId, isClusterFrame }: { testFileId: string; isClusterFrame: boolean }) {
    builder = getApplicationBuilder();

    if (isClusterFrame) {
      builder.setEnvironmentToClusterFrame();
    }

    frameSpecificWinstonLogInMainMock = vi.fn();
    frameSpecificCloseLogInMainMock = vi.fn();

    builder.beforeApplicationStart(({ mainDi }) => {
      // The fake message bridge sends every message from this frame
      const sender = { frameId: 42, processId: 42 };

      mainDi.override(isRootFrameInjectable, () => (frame) => !isClusterFrame && frame.frameId === sender.frameId);

      if (isClusterFrame) {
        // What the cluster frame tells main when it starts
        runInAction(() => {
          mainDi.inject(clusterFramesInjectable).set("some-cluster-id", sender);
        });
      }

      mainDi.override(
        createIpcFileLoggerTransportInjectable,
        () => (fileId: string) =>
          ({
            log: fileId === testFileId ? frameSpecificWinstonLogInMainMock : noop,
            close: fileId === testFileId ? frameSpecificCloseLogInMainMock : noop,
          }) as unknown as winston.transport,
      );
    });

    builder.beforeWindowStart(({ windowDi }) => {
      windowDi.unoverride(rendererLogBackendInjectable);

      // Now that the actual backend is in use, let's not be noisy and deregister the console sink
      runInAction(() => {
        windowDi.deregister(browserLoggerTransportInjectable);
      });
    });

    await builder.render();
    windowDi = builder.applicationWindow.only.di;
    logWarningInRenderer = windowDi.inject(logWarningInjectionToken);

    // Only what the test itself logs
    frameSpecificWinstonLogInMainMock.mockClear();
  }

  const freezeTime = () => {
    const now = new Date("2026-12-10T13:05:03.123Z");

    vi.useFakeTimers({ now, toFake: ["Date"] });

    return now;
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("given in root frame", () => {
    beforeEach(async () => {
      await setUpTestApplication({
        testFileId: "renderer-root-frame",
        isClusterFrame: false,
      });
    });

    it("when logging a warning in renderer, writes to frame specific Winston log", async () => {
      const loggedAt = freezeTime();

      logWarningInRenderer("some-warning");
      expect(frameSpecificWinstonLogInMainMock).toHaveBeenCalledWith(
        {
          level: "warn",
          message: "some-warning",
          [MESSAGE]: `${formatLogTimestamp(loggedAt)} warn: some-warning`,
        },
        expect.any(Function),
      );
    });

    it("when logging several lines in renderer, writes them in the order of the calls, with the placeholders replaced and the data in JSON", () => {
      const loggedAt = freezeTime();

      logWarningInRenderer("first");
      logWarningInRenderer("second %s", "line", { some: "data" });
      logWarningInRenderer("third", 42);

      expect(frameSpecificWinstonLogInMainMock.mock.calls.map(([entry]) => entry[MESSAGE])).toEqual([
        `${formatLogTimestamp(loggedAt)} warn: first`,
        `${formatLogTimestamp(loggedAt)} warn: second line {"some":"data"}`,
        `${formatLogTimestamp(loggedAt)} warn: third 42`,
      ]);
    });

    it("when logging below info in renderer, writes nothing to the file", () => {
      windowDi.inject(logDebugInjectionToken)("some-debug");

      expect(frameSpecificWinstonLogInMainMock).not.toHaveBeenCalled();
    });

    it("when closing the renderer frame, closes specific log transport in main", () => {
      const closeRendererLogFile = windowDi.inject(closeRendererLogFileInjectable);

      // Log something to create the transport to be closed
      logWarningInRenderer("irrelevant");

      closeRendererLogFile();

      expect(frameSpecificCloseLogInMainMock).toHaveBeenCalled();
    });
  });

  describe("given in cluster frame", () => {
    beforeEach(async () => {
      await setUpTestApplication({
        testFileId: "renderer-cluster-some-cluster-id-frame",
        isClusterFrame: true,
      });
    });

    it("when closing the cluster frame, closes its log transport in main", () => {
      logWarningInRenderer("irrelevant");
      windowDi.inject(closeRendererLogFileInjectable)();

      expect(frameSpecificCloseLogInMainMock).toHaveBeenCalled();
    });

    it("when logging a warning in renderer, writes to frame specific Winston log", async () => {
      const loggedAt = freezeTime();

      logWarningInRenderer("some-warning");
      expect(frameSpecificWinstonLogInMainMock).toHaveBeenCalledWith(
        {
          level: "warn",
          message: "some-warning",
          [MESSAGE]: `${formatLogTimestamp(loggedAt)} warn: some-warning`,
        },
        expect.any(Function),
      );
    });
  });
});
