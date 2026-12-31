/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

export type LogLevel = "error" | "warn" | "info" | "debug" | "silly";

/**
 * Where the log functions of this package write to.
 *
 * The package registers no backend of its own: each process registers exactly
 * one, so that the package itself needs neither Node nor a logging library.
 */
export interface LogBackend {
  /**
   * Whether a message at the level would be written anywhere. The log
   * functions skip a message for which it is false, so that its data is never
   * formatted.
   */
  isLevelEnabled(level: LogLevel): boolean;

  /**
   * Writes a message with its data. `message` already carries the prefix of
   * the logger that wrote it.
   */
  log(level: LogLevel, message: string, data: unknown[]): void;
}

export const logBackendInjectionToken = getInjectionToken<LogBackend>({
  id: "log-backend",
});
