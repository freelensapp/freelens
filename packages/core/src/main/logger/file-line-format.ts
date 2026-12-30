/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MESSAGE, SPLAT } from "triple-beam";
import { format } from "winston";
import { formatLogLine } from "../../common/logger/format-log-line";

import type { TransformableInfo } from "logform";

/**
 * The placeholders winston looks for before it merges the first argument into
 * the entry, as in `formatRegExp` of its `logger.js`.
 */
const winstonPlaceholders = /%[scdjifoO%]/;

/**
 * The message as the caller wrote it.
 *
 * When the first argument is an object with a `message`, and the message has no
 * placeholder, winston's `log` appends that `message` to the message of the
 * entry before any format runs. Take it off again, so that the file line of
 * main is the same as the one of a frame.
 */
const originalMessageOf = (message: string, data: unknown[]): string => {
  const [first] = data;

  if (typeof first !== "object" || first === null) {
    return message;
  }

  const appended = (first as { message?: unknown }).message;

  if (!appended) {
    return message;
  }

  const suffix = ` ${appended}`;

  if (!message.endsWith(suffix)) {
    return message;
  }

  const candidate = message.slice(0, -suffix.length);

  return winstonPlaceholders.test(candidate) ? message : candidate;
};

/**
 * Builds the line of the log file, `[MESSAGE]`, from the arguments of the log
 * call with the formatter the frames use, so that every line of every log file
 * has the same shape and starts with a timestamp.
 *
 * It has to run before `format.splat()`, which merges the arguments into the
 * entry and empties `[SPLAT]` when there are several of them. The transports
 * with a format of their own, such as the console, replace `[MESSAGE]`.
 */
export const fileLineFormat = format((info: TransformableInfo) => {
  const splat = (info as Record<symbol, unknown>)[SPLAT];
  const data = Array.isArray(splat) ? [...splat] : [];
  const message = typeof info.message === "string" ? info.message : String(info.message);

  (info as Record<symbol, unknown>)[MESSAGE] = formatLogLine({
    time: new Date(),
    level: info.level,
    message: originalMessageOf(message, data),
    data,
  }).line;

  return info;
});
