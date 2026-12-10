/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { logBackendInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { winstonLoggerInjectable } from "./winston-logger.injectable";

/**
 * The backend of the log functions in main: the winston logger with the
 * console and file transports.
 */
const winstonLogBackendInjectable = getInjectable({
  id: "winston-log-backend",
  instantiate: (di) => {
    const winstonLogger = di.inject(winstonLoggerInjectable);

    return {
      // winston runs the format of the logger, which serializes the data, before
      // its transports filter the entry by level. `isLevelEnabled` compares
      // with the level of each transport, and with the level of the logger for
      // a transport that has none, as the transports themselves do.
      isLevelEnabled: (level) => winstonLogger.isLevelEnabled(level),
      log: (level, message, data) => {
        winstonLogger[level](message, ...data);
      },
    };
  },
  injectionToken: logBackendInjectionToken,
});

export default winstonLogBackendInjectable;
