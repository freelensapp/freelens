/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { configure } from "safe-stable-stringify";

/**
 * Sorted keys, circular references written as `"[Circular]"` and a `BigInt`
 * as a number: the options winston wrote the JSON of a line with.
 */
const stringify = configure({ bigint: true, circularValue: "[Circular]", deterministic: true });

const placeholders = /%[sdifjoO%]/g;

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/**
 * The local time in ISO 8601 with milliseconds and the offset, for example
 * `2026-12-10T14:05:03.123+01:00`. An offset of zero is written `+00:00`.
 */
export const formatLogTimestamp = (time: Date): string => {
  const offset = -time.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const absoluteOffset = Math.abs(offset);

  return (
    `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}` +
    `T${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}.${pad(time.getMilliseconds(), 3)}` +
    `${sign}${pad(Math.floor(absoluteOffset / 60))}:${pad(absoluteOffset % 60)}`
  );
};

/**
 * An `Error` has no enumerable fields of its own but those added to it, so JSON
 * would write `{}`. Write its stack, which starts with its name and message,
 * its cause, and whatever was added to it, such as a `code`.
 */
const serializeError = (error: Error): Record<string, unknown> => {
  const serialized: Record<string, unknown> = { ...error };

  serialized.stack = error.stack ?? String(error);

  if (error.cause !== undefined) {
    serialized.cause = error.cause;
  }

  return serialized;
};

const replacer = (_key: string, value: unknown) => (value instanceof Error ? serializeError(value) : value);

const describeFunction = (value: (...args: unknown[]) => unknown) => `[Function: ${value.name || "anonymous"}]`;

/**
 * The JSON of a value. A value that has none at the top level (`undefined`, a
 * function, a symbol) is written as text, so that no argument is lost.
 */
const toJson = (value: unknown): string => {
  const json = stringify(value, replacer);

  if (json !== undefined) {
    return json;
  }

  return typeof value === "function" ? describeFunction(value as (...args: unknown[]) => unknown) : String(value);
};

const formatNumber = (value: number) => (Object.is(value, -0) ? "-0" : String(value));

/**
 * `%s`: a string as it is, an `Error` as `Name: message`, an object with a
 * `toString` of its own through it, and any other object as JSON.
 */
const formatString = (value: unknown): string => {
  switch (typeof value) {
    case "string":
      return value;
    case "number":
      return formatNumber(value);
    case "bigint":
      return `${value}n`;
    case "function":
      return describeFunction(value as (...args: unknown[]) => unknown);
    case "object":
      if (value === null) {
        return "null";
      }

      if (value instanceof Error) {
        return String(value);
      }

      if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
      }

      if (
        typeof value.toString === "function" &&
        value.toString !== Object.prototype.toString &&
        !Array.isArray(value)
      ) {
        return String(value);
      }

      return toJson(value);
    default:
      return String(value);
  }
};

const formatPlaceholder = (placeholder: string, value: unknown): string => {
  switch (placeholder) {
    case "%s":
      return formatString(value);
    case "%d":
      if (typeof value === "bigint") {
        return `${value}n`;
      }

      return typeof value === "symbol" ? "NaN" : formatNumber(Number(value));
    case "%i":
      if (typeof value === "bigint") {
        return `${value}n`;
      }

      return typeof value === "symbol" ? "NaN" : formatNumber(Number.parseInt(String(value), 10));
    case "%f":
      return typeof value === "symbol" ? "NaN" : formatNumber(Number.parseFloat(String(value)));
    default:
      // `%j`, `%o` and `%O`: JSON, where Node would inspect the value for `%o`
      // and `%O`
      return toJson(value);
  }
};

export interface InterpolatedMessage {
  /**
   * The message with its placeholders replaced by the arguments.
   */
  message: string;

  /**
   * The arguments that no placeholder took, in their order.
   */
  rest: unknown[];
}

/**
 * Replaces the placeholders `%s`, `%d`, `%i`, `%f`, `%j`, `%o` and `%O` with the
 * arguments in their order, and `%%` with `%`, as Node's `util.format` does.
 * A placeholder that has no argument left stays as it is. A message without
 * arguments is not touched at all, so that `%%` stays `%%`.
 */
export const interpolateLogMessage = (message: string, data: unknown[]): InterpolatedMessage => {
  if (data.length === 0) {
    return { message, rest: [] };
  }

  let index = 0;

  const interpolated = message.replace(placeholders, (placeholder) => {
    if (placeholder === "%%") {
      return "%";
    }

    if (index >= data.length) {
      return placeholder;
    }

    return formatPlaceholder(placeholder, data[index++]);
  });

  return { message: interpolated, rest: data.slice(index) };
};

export interface LogLineInput {
  time: Date;
  level: string;
  message: string;
  data: unknown[];
}

export interface FormattedLogLine {
  /**
   * The message with its placeholders replaced.
   */
  message: string;

  /**
   * The line of a log file: `<timestamp> <level>: <message>`, followed by the
   * JSON of each argument that no placeholder took, separated by spaces.
   */
  line: string;
}

/**
 * The line of a log file, the same in main and in the renderer.
 */
export const formatLogLine = ({ time, level, message, data }: LogLineInput): FormattedLogLine => {
  const interpolated = interpolateLogMessage(message, data);
  const json = interpolated.rest.map(toJson);

  return {
    message: interpolated.message,
    line: [`${formatLogTimestamp(time)} ${level}: ${interpolated.message}`, ...json].join(" "),
  };
};
