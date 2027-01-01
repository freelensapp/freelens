/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { writeToBrowserConsole } from "./browser-console-transport";
import { rendererLogSinkInjectionToken } from "./log-sink-injection-token";

const browserLoggerTransportInjectable = getInjectable({
  id: "browser-logger-transport",
  instantiate: () => ({ write: writeToBrowserConsole }),
  injectionToken: rendererLogSinkInjectionToken,
});

export default browserLoggerTransportInjectable;
