/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { LogLevel } from "@freelensapp/logger";

export interface RendererLogEntry {
  /**
   * The moment of the log call.
   */
  time: Date;
  level: LogLevel;

  /**
   * The message as given, with the prefix of the logger and its placeholders
   * not yet replaced.
   */
  message: string;
  data: unknown[];
}

/**
 * A place the log functions of a frame write to. The backend calls every sink
 * synchronously, in the order of the log calls.
 */
export interface RendererLogSink {
  write(entry: RendererLogEntry): void;
}

export const rendererLogSinkInjectionToken = getInjectionToken<RendererLogSink>({
  id: "renderer-log-sink",
});
