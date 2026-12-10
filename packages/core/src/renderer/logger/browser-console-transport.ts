/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { LogLevel } from "@freelensapp/logger";

import type { RendererLogEntry } from "./log-sink-injection-token";

const consoleMethods: Record<LogLevel, "debug" | "error" | "info" | "warn"> = {
  error: "error",
  warn: "warn",
  info: "info",
  debug: "debug",
  silly: "debug",
};

/**
 * Writes an entry to the console of the frame, with the `console` method of its
 * level, so that the level filter of the devtools works.
 *
 * The arguments go to the console as they were given: an `Error` stays
 * inspectable, and the console replaces the placeholders of the message itself.
 */
export const writeToBrowserConsole = ({ level, message, data }: RendererLogEntry) => {
  console[consoleMethods[level]](message, ...data);
};
