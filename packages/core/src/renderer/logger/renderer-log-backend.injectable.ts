/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { logBackendInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { rendererLogSinkInjectionToken } from "./log-sink-injection-token";

import type { LogLevel } from "@freelensapp/logger";

const severities: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 5,
  silly: 6,
};

/**
 * A frame writes `info` and above, to its console and to its log file. There
 * is no preference for it: the environment of main, where `LOG_LEVEL` would
 * come from, is not the one of the renderer.
 */
const threshold = severities.info;

/**
 * The backend of the log functions in a frame. It formats nothing itself: each
 * sink formats what it needs, and only for a message at or above the
 * threshold.
 */
const rendererLogBackendInjectable = getInjectable({
  id: "renderer-log-backend",
  instantiate: (di) => {
    const sinks = di.injectMany(rendererLogSinkInjectionToken);
    const isLevelEnabled = (level: LogLevel) => severities[level] <= threshold;

    return {
      isLevelEnabled,
      log: (level, message, data) => {
        if (!isLevelEnabled(level)) {
          return;
        }

        const entry = { time: new Date(), level, message, data };

        for (const sink of sinks) {
          sink.write(entry);
        }
      },
    };
  },
  injectionToken: logBackendInjectionToken,
});

export default rendererLogBackendInjectable;
