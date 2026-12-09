/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { registerFeature } from "@freelensapp/feature-core";
import { getFeature } from "@freelensapp/feature-core/src/feature";
import { createContainer, getInjectable } from "@ogre-tools/injectable";
import { describe, expect, it, vi } from "vitest";
import TransportStream from "winston-transport";
import { loggerFeature } from "./feature";
import {
  logDebugInjectionToken,
  logErrorInjectionToken,
  loggerInjectable,
  logInfoInjectionToken,
  logSillyInjectionToken,
  logWarningInjectionToken,
} from "./logger.injectable";
import { prefixedLoggerInjectable } from "./prefixed-logger.injectable";
import { loggerTransportInjectionToken } from "./transports";
import { winstonLoggerInjectable } from "./winston-logger.injectable";

describe("logger", () => {
  [
    { scenario: "debug" as const, injectionToken: logDebugInjectionToken },
    { scenario: "info" as const, injectionToken: logInfoInjectionToken },
    { scenario: "warn" as const, injectionToken: logWarningInjectionToken },
    { scenario: "error" as const, injectionToken: logErrorInjectionToken },
    { scenario: "silly" as const, injectionToken: logSillyInjectionToken },
  ].forEach(({ scenario, injectionToken }) => {
    it(`given not inside a Feature, when logging "${scenario}", does so without a prefix`, () => {
      const di = createContainer("irrelevant");

      registerFeature(di, loggerFeature);

      const winstonLoggerStub = { [scenario]: vi.fn(), isLevelEnabled: () => true } as any;

      di.override(winstonLoggerInjectable, () => winstonLoggerStub);

      const logScenario = di.inject(injectionToken);

      logScenario("some-message", "some-data");

      expect(winstonLoggerStub[scenario]).toHaveBeenCalledWith("some-message", "some-data");
    });

    it(`given not inside a Feature, when logging "${scenario}" using legacy logger, does so without a prefix`, () => {
      const di = createContainer("irrelevant");

      registerFeature(di, loggerFeature);

      const winstonLoggerStub = { [scenario]: vi.fn(), isLevelEnabled: () => true } as any;

      di.override(winstonLoggerInjectable, () => winstonLoggerStub);

      const logger = di.inject(loggerInjectable);

      logger[scenario]("some-message", "some-data");

      expect(winstonLoggerStub[scenario]).toHaveBeenCalledWith("some-message", "some-data");
    });

    it(`given not inside a Feature, when logging "${scenario}" using legacy prefixed logger, does so without a feature prefix`, () => {
      const di = createContainer("irrelevant");

      registerFeature(di, loggerFeature);

      const winstonLoggerStub = { [scenario]: vi.fn(), isLevelEnabled: () => true } as any;

      di.override(winstonLoggerInjectable, () => winstonLoggerStub);

      const logger = di.inject(prefixedLoggerInjectable, "A-PREFIX");

      logger[scenario]("some-message", "some-data");

      expect(winstonLoggerStub[scenario]).toHaveBeenCalledWith("[A-PREFIX]: some-message", "some-data");
    });

    it(`given inside a Feature, when logging "${scenario}", does so with Feature's id as prefix without trailing '-feature' to avoid redundancy`, () => {
      const di = createContainer("irrelevant");

      const logScenarioInFeature = getInjectable({
        id: "some-functionality",
        instantiate: (di) => di.inject(injectionToken),
      });

      const someFeature = getFeature({
        id: "some-feature",

        register: (di) => {
          di.register(logScenarioInFeature);
        },

        dependencies: [loggerFeature],
      });

      registerFeature(di, someFeature);

      const winstonLoggerStub = { [scenario]: vi.fn(), isLevelEnabled: () => true } as any;

      di.override(winstonLoggerInjectable, () => winstonLoggerStub);

      const logScenario = di.inject(logScenarioInFeature);

      logScenario("some-message", "some-data");

      expect(winstonLoggerStub[scenario]).toHaveBeenCalledWith("[SOME]: some-message", "some-data");
    });
  });

  it("given a single transport, when logging, does not throw, and does call the transport", () => {
    const di = createContainer("irrelevant");
    const log = vi.fn().mockImplementation((data, next) => next());

    registerFeature(di, loggerFeature);

    di.register(
      getInjectable({
        id: "some-transport",
        instantiate: () => new TransportStream({ log }),
        injectionToken: loggerTransportInjectionToken,
      }),
    );

    const logger = di.inject(loggerInjectable);

    logger.info("some-message", "some-data");

    expect(log).toHaveBeenCalled();
  });

  describe("given transports with levels", () => {
    const setUp = (transportLevels: (string | undefined)[]) => {
      const di = createContainer("irrelevant");

      registerFeature(di, loggerFeature);

      const logs = transportLevels.map((level, index) => {
        const log = vi.fn().mockImplementation((data, next) => next());

        di.register(
          getInjectable({
            id: `some-transport-${index}`,
            instantiate: () => new TransportStream({ level, log }),
            injectionToken: loggerTransportInjectionToken,
          }),
        );

        return log;
      });

      return {
        logger: di.inject(loggerInjectable),
        winstonLogger: di.inject(winstonLoggerInjectable),
        logs,
      };
    };

    const getData = () => {
      const toJSON = vi.fn(() => "some-serialized-data");

      return { toJSON, data: { some: { toJSON } } };
    };

    // The transports write asynchronously once the logger has formatted the message.
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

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
            di.register(logDebugInFeature);
            di.register(
              getInjectable({
                id: "some-transport",
                instantiate: () => new TransportStream({ level: "info", log: vi.fn() }),
                injectionToken: loggerTransportInjectionToken,
              }),
            );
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
});
