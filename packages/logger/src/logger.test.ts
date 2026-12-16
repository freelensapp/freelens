/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { registerFeature } from "@freelensapp/feature-core";
import { getFeature } from "@freelensapp/feature-core/src/feature";
import { createContainer, getInjectable } from "@ogre-tools/injectable";
import { describe, expect, it, vi } from "vitest";
import { loggerFeature } from "./feature";
import { logBackendInjectionToken } from "./log-backend";
import {
  logDebugInjectionToken,
  logErrorInjectionToken,
  loggerInjectable,
  logInfoInjectionToken,
  logSillyInjectionToken,
  logWarningInjectionToken,
} from "./logger.injectable";
import { prefixedLoggerInjectable } from "./prefixed-logger.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { LogBackend, LogLevel } from "./log-backend";

const registerBackend = (di: DiContainer, isLevelEnabled: (level: LogLevel) => boolean = () => true) => {
  const backend = { isLevelEnabled: vi.fn(isLevelEnabled), log: vi.fn() } satisfies LogBackend;

  di.register(
    getInjectable({
      id: "some-log-backend",
      instantiate: () => backend,
      injectionToken: logBackendInjectionToken,
    }),
  );

  return backend;
};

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

      const backend = registerBackend(di);

      const logScenario = di.inject(injectionToken);

      logScenario("some-message", "some-data");

      expect(backend.log).toHaveBeenCalledWith(scenario, "some-message", ["some-data"]);
    });

    it(`given not inside a Feature, when logging "${scenario}" using legacy logger, does so without a prefix`, () => {
      const di = createContainer("irrelevant");

      registerFeature(di, loggerFeature);

      const backend = registerBackend(di);

      const logger = di.inject(loggerInjectable);

      logger[scenario]("some-message", "some-data");

      expect(backend.log).toHaveBeenCalledWith(scenario, "some-message", ["some-data"]);
    });

    it(`given not inside a Feature, when logging "${scenario}" using legacy prefixed logger, does so without a feature prefix`, () => {
      const di = createContainer("irrelevant");

      registerFeature(di, loggerFeature);

      const backend = registerBackend(di);

      const logger = di.inject(prefixedLoggerInjectable, "A-PREFIX");

      logger[scenario]("some-message", "some-data");

      expect(backend.log).toHaveBeenCalledWith(scenario, "[A-PREFIX]: some-message", ["some-data"]);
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

      const backend = registerBackend(di);

      const logScenario = di.inject(logScenarioInFeature);

      logScenario("some-message", "some-data");

      expect(backend.log).toHaveBeenCalledWith(scenario, "[SOME]: some-message", ["some-data"]);
    });
  });

  it("given the backend does not write a level, when logging at it, does not call the backend and does not touch the data", () => {
    const di = createContainer("irrelevant");

    registerFeature(di, loggerFeature);

    const backend = registerBackend(di, (level) => level !== "debug");
    const toJSON = vi.fn(() => "some-serialized-data");

    di.inject(logDebugInjectionToken)("some-message", { some: { toJSON } });
    di.inject(loggerInjectable).debug("some-message", { some: { toJSON } });

    expect(backend.isLevelEnabled).toHaveBeenCalledWith("debug");
    expect(backend.log).not.toHaveBeenCalled();
    expect(toJSON).not.toHaveBeenCalled();
  });

  it("given the backend writes a level, when logging at it, passes the data as given", () => {
    const di = createContainer("irrelevant");

    registerFeature(di, loggerFeature);

    const backend = registerBackend(di);
    const error = new Error("some-error");

    di.inject(loggerInjectable).error("some-message", error, 42, null);

    expect(backend.log).toHaveBeenCalledWith("error", "some-message", [error, 42, null]);
    expect(backend.log.mock.calls[0][2][0]).toBe(error);
  });

  it("registers no backend of its own", () => {
    const di = createContainer("irrelevant");

    registerFeature(di, loggerFeature);

    expect(di.injectMany(logBackendInjectionToken)).toEqual([]);
  });
});
