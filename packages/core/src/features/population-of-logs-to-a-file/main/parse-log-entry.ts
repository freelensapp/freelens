/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MESSAGE } from "triple-beam";

import type { LogLevel } from "@freelensapp/logger";

/**
 * The longest `message` and `internalMessage` main writes, in UTF-16 code
 * units. A longer one is cut there and marked, so that one line cannot take a
 * large part of the 1 MiB of a log file.
 */
export const maxLogLineLength = 64 * 1024;

const logLevels: ReadonlySet<string> = new Set<LogLevel>(["error", "warn", "info", "debug", "silly"]);

/**
 * What main gives the file transport: only these fields, whatever else the
 * frame sent. Winston writes `[MESSAGE]`, the line the frame built.
 */
export interface FrameLogEntry {
  level: LogLevel;
  message: string;
  [MESSAGE]: string;
}

export type ParsedLogEntry = { entry: FrameLogEntry; error?: undefined } | { entry?: undefined; error: string };

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
};

export const truncateLogText = (text: string) => {
  if (text.length <= maxLogLineLength) {
    return text;
  }

  const highSurrogate = /[\uD800-\uDBFF]/;
  const end = highSurrogate.test(text[maxLogLineLength - 1]) ? maxLogLineLength - 1 : maxLogLineLength;

  return `${text.slice(0, end)} [truncated ${text.length - end} characters]`;
};

/**
 * Checks what a frame sent on the log file channel. Only a plain object with
 * a known level and two strings is accepted.
 */
export const parseLogEntry = (value: unknown): ParsedLogEntry => {
  if (!isPlainObject(value)) {
    return { error: "the entry is not a plain object" };
  }

  const { level, message, internalMessage } = value;

  if (typeof level !== "string" || !logLevels.has(level)) {
    return { error: "the level is not one of error, warn, info, debug or silly" };
  }

  if (typeof message !== "string") {
    return { error: "the message is not a string" };
  }

  if (typeof internalMessage !== "string") {
    return { error: "the line is not a string" };
  }

  return {
    entry: {
      level: level as LogLevel,
      message: truncateLogText(message),
      [MESSAGE]: truncateLogText(internalMessage),
    },
  };
};
