/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { createLogger, format } from "winston";
import { fileLineFormat } from "./file-line-format";
import { loggerTransportInjectionToken } from "./transport-injection-token";

export const winstonLoggerInjectable = getInjectable({
  id: "winston-logger",
  instantiate: (di) =>
    createLogger({
      format: format.combine(fileLineFormat(), format.splat(), format.timestamp({ format: "DD/MM/YYYY HH:mm:ss" })),
      transports: di.injectMany(loggerTransportInjectionToken),
    }),
});
