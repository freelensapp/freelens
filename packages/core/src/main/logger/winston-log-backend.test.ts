/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { registerFeature } from "@freelensapp/feature-core";
import { getFeature } from "@freelensapp/feature-core/src/feature";
import { logDebugInjectionToken, loggerFeature, loggerInjectionToken } from "@freelensapp/logger";
import { createContainer, getInjectable } from "@ogre-tools/injectable";
import { MESSAGE } from "triple-beam";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TransportStream from "winston-transport";
import { formatLogLine } from "../../common/logger/format-log-line";
import { loggerTransportInjectionToken } from "./transport-injection-token";
import winstonLogBackendInjectable from "./winston-log-backend.injectable";
import { winstonLoggerInjectable } from "./winston-logger.injectable";

import type { DiContainerForInjection } from "@ogre-tools/injectable";

const registerTransport = (
  di: DiContainerForInjection,
  id: string,
  options: ConstructorParameters<typeof TransportStream>[0],
) => {
  di.register(
    getInjectable({
      id,
      instantiate: () => new TransportStream(options),
      injectionToken: loggerTransportInjectionToken,
    }),
  );
};

const getDi = () => {
  const di = createContainer("irrelevant");

  registerFeature(di, loggerFeature);
  di.register(winstonLoggerInjectable, winstonLogBackendInjectable);

  return di;
};

// The transports write asynchronously once the logger has formatted the message.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the winston log backend of main", () => {
  it("given a single transport, when logging, does not throw, and does call the transport", () => {
    const di = getDi();
    const log = vi.fn().mockImplementation((data, next) => next());

    registerTransport(di, "some-transport", { log });

    di.inject(loggerInjectionToken).info("some-message", "some-data");

    expect(log).toHaveBeenCalled();
  });

  describe("given transports with levels", () => {
    const setUp = (transportLevels: (string | undefined)[]) => {
      const di = getDi();

      const logs = transportLevels.map((level, index) => {
        const log = vi.fn().mockImplementation((data, next) => next());

        registerTransport(di, `some-transport-${index}`, { level, log });

        return log;
      });

      return {
        logger: di.inject(loggerInjectionToken),
        winstonLogger: di.inject(winstonLoggerInjectable),
        logs,
      };
    };

    const getData = () => {
      const toJSON = vi.fn(() => "some-serialized-data");

      return { toJSON, data: { some: { toJSON } } };
    };

    it("when logging below the level of every transport, does not format the data, and calls no transport", async () => {
      const { logger, logs } = setUp(["info", "warn"]);
      const { toJSON, data } = getData();

      logger.debug("some-message", data);
      await flush();

      expect(toJSON).not.toHaveBeenCalled();
      expect(logs[0]).not.toHaveBeenCalled();
      expect(logs[1]).not.toHaveBeenCalled();
    });

    it("when logging at the level of a transport, formats the data, and calls only that transport", async () => {
      const { logger, logs } = setUp(["info", "debug"]);
      const { toJSON, data } = getData();

      logger.debug("some-message", data);
      await flush();

      expect(toJSON).toHaveBeenCalled();
      expect(logs[0]).not.toHaveBeenCalled();
      expect(logs[1]).toHaveBeenCalledWith(expect.objectContaining({ level: "debug" }), expect.any(Function));
    });

    it("when logging with a feature's log function below the level of every transport, does not format the data", async () => {
      const di = createContainer("irrelevant");
      const toJSON = vi.fn(() => "some-serialized-data");

      const logDebugInFeature = getInjectable({
        id: "some-functionality",
        instantiate: (di) => di.inject(logDebugInjectionToken),
      });

      registerFeature(
        di,
        getFeature({
          id: "some-feature",
          register: (di) => {
            di.register(logDebugInFeature, winstonLoggerInjectable, winstonLogBackendInjectable);
            registerTransport(di, "some-transport", { level: "info", log: vi.fn() });
          },
          dependencies: [loggerFeature],
        }),
      );

      di.inject(logDebugInFeature)("some-message", { some: { toJSON } });
      await flush();

      expect(toJSON).not.toHaveBeenCalled();
    });

    it("given a transport without a level, when logging below the level of the logger, calls no transport", async () => {
      const { logger, logs } = setUp([undefined]);

      logger.debug("some-message");
      await flush();

      expect(logs[0]).not.toHaveBeenCalled();
    });

    it("given a transport without a level, when logging at the level of the logger, calls the transport", async () => {
      const { logger, logs } = setUp([undefined]);

      logger.info("some-message");
      await flush();

      expect(logs[0]).toHaveBeenCalled();
    });

    it("given a transport without a level, when the level of the logger is lowered and logging at it, calls the transport", async () => {
      const { logger, winstonLogger, logs } = setUp([undefined]);

      winstonLogger.level = "debug";
      logger.debug("some-message");
      await flush();

      expect(logs[0]).toHaveBeenCalledWith(expect.objectContaining({ level: "debug" }), expect.any(Function));
    });

    it("given a transport at silly, when logging silly, calls the transport", async () => {
      const { logger, logs } = setUp(["debug", "silly"]);

      logger.silly("some-message");
      await flush();

      expect(logs[0]).not.toHaveBeenCalled();
      expect(logs[1]).toHaveBeenCalledWith(expect.objectContaining({ level: "silly" }), expect.any(Function));
    });

    it("given a transport removed, when logging at its level only, calls no transport", async () => {
      const { logger, winstonLogger, logs } = setUp(["info", "debug"]);

      winstonLogger.remove(winstonLogger.transports[1]);
      logger.debug("some-message");
      await flush();

      expect(logs[0]).not.toHaveBeenCalled();
      expect(logs[1]).not.toHaveBeenCalled();
    });
  });

  describe("the line of the log file", () => {
    let entries: Record<string | symbol, unknown>[];
    let logger: ReturnType<typeof getLogger>;

    const getLogger = () => {
      const di = getDi();

      registerTransport(di, "some-file-transport", {
        level: "silly",
        log: (entry: Record<string | symbol, unknown>, next: () => void) => {
          entries.push(entry);
          next();
        },
      });

      return di.inject(loggerInjectionToken);
    };

    const lineOf = (index: number) => entries[index][MESSAGE] as string;

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date("2026-12-10T13:05:03.123Z"), toFake: ["Date"] });
      entries = [];
      logger = getLogger();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("starts with the local time with milliseconds and the offset", async () => {
      logger.info("some-message");
      await flush();

      expect(lineOf(0)).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d\d:\d\d info: some-message$/);
      // The tests run with TZ=UTC
      expect(lineOf(0)).toBe("2026-12-10T13:05:03.123+00:00 info: some-message");
    });

    const error = new Error("boom");

    it.each<[string, string, unknown[]]>([
      ["a plain message", "[PFX]: plain", []],
      ["an object", "msg", [{ filePath: "/x" }]],
      ["an error", "failed", [error]],
      ["two objects", "msg", [{ a: 1 }, { b: 2 }]],
      ["a placeholder", "connected to %s", ["c"]],
      ["a number", "n", [42]],
      ["null", "nul", [null]],
      ["a string", "msg", ["some-data"]],
      ["two strings", "msg", ["a", "b"]],
      ["an object with message and level", "m", [{ message: "inner", level: "x" }]],
      ["an object with a message and a placeholder", "100%% of %s", [{ message: "inner" }]],
      ["an array", "msg", [["a", "b"]]],
    ])("given %s, writes the line the frames write", async (_, message, data) => {
      logger.warn(message, ...data);
      await flush();

      expect(lineOf(0)).toBe(formatLogLine({ time: new Date(), level: "warn", message, data }).line);
    });

    it("given an error, writes its stack and not its message after the message", async () => {
      logger.error("failed", error);
      await flush();

      expect(lineOf(0)).toBe(`2026-12-10T13:05:03.123+00:00 error: failed ${JSON.stringify({ stack: error.stack })}`);
    });

    it("keeps the fields of the entry that the console transport prints", async () => {
      logger.error("failed", error);
      logger.warn("msg", { a: 1 }, { b: 2 });
      await flush();

      expect(entries[0]).toEqual(
        expect.objectContaining({
          level: "error",
          message: "failed boom",
          stack: error.stack,
          timestamp: "10/12/2026 13:05:03",
        }),
      );
      expect(entries[1]).toEqual(expect.objectContaining({ level: "warn", message: "msg", a: 1, b: 2 }));
    });
  });
});
