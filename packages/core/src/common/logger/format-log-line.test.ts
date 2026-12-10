/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { formatLogLine, formatLogTimestamp, interpolateLogMessage } from "./format-log-line";

// The tests run with TZ=UTC
const time = new Date("2026-12-10T13:05:03.123Z");
const timestamp = "2026-12-10T13:05:03.123+00:00";

const lineOf = (level: string, message: string, ...data: unknown[]) =>
  formatLogLine({ time, level, message, data }).line;

const errorWithStack = (message: string, stack: string) => {
  const error = new Error(message);

  error.stack = stack;

  return error;
};

describe("formatLogTimestamp", () => {
  it("writes the local time in ISO 8601 with milliseconds and the offset", () => {
    expect(formatLogTimestamp(time)).toBe(timestamp);
  });

  it("pads every field", () => {
    expect(formatLogTimestamp(new Date("2026-01-02T03:04:05.006Z"))).toBe("2026-01-02T03:04:05.006+00:00");
  });

  it("writes a positive and a negative offset with hours and minutes", () => {
    const at = (offsetInMinutes: number) => {
      const date = new Date(time);

      date.getTimezoneOffset = () => -offsetInMinutes;

      return date;
    };

    // The fields are those of the time zone of the test run; only the offset is
    // under test here
    expect(formatLogTimestamp(at(60))).toMatch(/\+01:00$/);
    expect(formatLogTimestamp(at(330))).toMatch(/\+05:30$/);
    expect(formatLogTimestamp(at(-150))).toMatch(/-02:30$/);
    expect(formatLogTimestamp(at(0))).toMatch(/\+00:00$/);
  });
});

describe("formatLogLine", () => {
  it("starts with the timestamp, followed by the level and the message", () => {
    expect(lineOf("info", "[PFX]: plain")).toBe(`${timestamp} info: [PFX]: plain`);
  });

  it("writes an object as JSON with sorted keys", () => {
    expect(lineOf("warn", "msg", { filePath: "/x", a: 1 })).toBe(`${timestamp} warn: msg {"a":1,"filePath":"/x"}`);
  });

  it("writes the stack of an error, without appending its message to the message", () => {
    const error = errorWithStack("boom", "Error: boom\n    at somewhere");

    expect(lineOf("error", "failed", error)).toBe(
      `${timestamp} error: failed {"stack":"Error: boom\\n    at somewhere"}`,
    );
  });

  it("writes the fields added to an error and its cause", () => {
    const cause = errorWithStack("inner", "Error: inner");
    const error = Object.assign(errorWithStack("outer", "Error: outer"), { code: "ENOENT" });

    error.cause = cause;

    expect(lineOf("error", "failed", error)).toBe(
      `${timestamp} error: failed {"cause":{"stack":"Error: inner"},"code":"ENOENT","stack":"Error: outer"}`,
    );
  });

  it("writes an error without a stack by its name and message", () => {
    const error = new Error("boom");

    error.stack = undefined;

    expect(lineOf("error", "failed", error)).toBe(`${timestamp} error: failed {"stack":"Error: boom"}`);
  });

  it("writes an error inside an object", () => {
    const error = errorWithStack("boom", "Error: boom");

    expect(lineOf("error", "failed", { error })).toBe(`${timestamp} error: failed {"error":{"stack":"Error: boom"}}`);
  });

  it("writes each of several objects, without merging them", () => {
    expect(lineOf("error", "msg", { a: 1 }, { a: 2, b: 2 })).toBe(`${timestamp} error: msg {"a":1} {"a":2,"b":2}`);
  });

  it("replaces a placeholder, and writes no argument twice", () => {
    expect(lineOf("info", "connected to %s", "c")).toBe(`${timestamp} info: connected to c`);
  });

  it.each([
    [42, "42"],
    [null, "null"],
    [0, "0"],
    [false, "false"],
  ])("writes %s", (value, json) => {
    expect(lineOf("info", "value", value)).toBe(`${timestamp} info: value ${json}`);
  });

  it("writes a string as a JSON string, not spread into characters", () => {
    expect(lineOf("info", "msg", "some-data")).toBe(`${timestamp} info: msg "some-data"`);
  });

  it("writes every one of several strings", () => {
    expect(lineOf("info", "msg", "a", "b")).toBe(`${timestamp} info: msg "a" "b"`);
  });

  it("writes an array as a JSON array, not spread into its items", () => {
    expect(lineOf("info", "msg", ["a", "b"])).toBe(`${timestamp} info: msg ["a","b"]`);
  });

  it("keeps the level and the message when the data has fields of the same name", () => {
    expect(lineOf("info", "m", { message: "inner", level: "x" })).toBe(
      `${timestamp} info: m {"level":"x","message":"inner"}`,
    );
  });

  it("writes a value without JSON as text", () => {
    function someFunction() {}

    expect(lineOf("info", "msg", undefined, someFunction, Symbol("s"))).toBe(
      `${timestamp} info: msg undefined [Function: someFunction] Symbol(s)`,
    );
  });

  it("tolerates a circular reference", () => {
    const data: Record<string, unknown> = { a: 1 };

    data.self = data;

    expect(lineOf("info", "msg", data)).toBe(`${timestamp} info: msg {"a":1,"self":"[Circular]"}`);
  });

  it("writes a BigInt as a number", () => {
    expect(lineOf("info", "msg", { n: 10n })).toBe(`${timestamp} info: msg {"n":10}`);
  });

  it("uses the toJSON of the data", () => {
    expect(lineOf("info", "msg", { some: { toJSON: () => "serialized" } })).toBe(
      `${timestamp} info: msg {"some":"serialized"}`,
    );
  });

  it("answers the message with its placeholders replaced", () => {
    expect(formatLogLine({ time, level: "info", message: "to %s", data: ["c", { a: 1 }] })).toEqual({
      message: "to c",
      line: `${timestamp} info: to c {"a":1}`,
    });
  });
});

describe("interpolateLogMessage", () => {
  it.each<[string, unknown[], string]>([
    ["%s", ["text"], "text"],
    ["%s", [42], "42"],
    ["%s", [-0], "-0"],
    ["%s", [10n], "10n"],
    ["%s", [null], "null"],
    ["%s", [undefined], "undefined"],
    ["%s", [{ a: 1 }], '{"a":1}'],
    ["%s", [["a", 1]], '["a",1]'],
    ["%s", [new Error("boom")], "Error: boom"],
    ["%s", [{ toString: () => "own" }], "own"],
    ["%s", [new Date("2026-12-10T13:05:03.123Z")], "2026-12-10T13:05:03.123Z"],
    ["%d", ["42.5"], "42.5"],
    ["%d", [10n], "10n"],
    ["%d", [Symbol("s")], "NaN"],
    ["%d", ["x"], "NaN"],
    ["%i", ["42.5"], "42"],
    ["%i", [10n], "10n"],
    ["%f", ["42.5abc"], "42.5"],
    ["%f", [Symbol("s")], "NaN"],
    ["%j", [{ b: 1, a: 2 }], '{"a":2,"b":1}'],
    ["%j", ["text"], '"text"'],
    ["%o", [{ a: [1] }], '{"a":[1]}'],
    ["%O", [{ a: [1] }], '{"a":[1]}'],
  ])("replaces %s with %o as %s", (placeholder, data, expected) => {
    expect(interpolateLogMessage(`<${placeholder}>`, data)).toEqual({ message: `<${expected}>`, rest: [] });
  });

  it("replaces the placeholders in their order", () => {
    expect(interpolateLogMessage("%s and %d of %j", ["a", 2, { c: 3 }])).toEqual({
      message: 'a and 2 of {"c":3}',
      rest: [],
    });
  });

  it("replaces %% with %, without taking an argument", () => {
    expect(interpolateLogMessage("100%% of %s", ["x"])).toEqual({ message: "100% of x", rest: [] });
  });

  it("leaves a placeholder without an argument as it is", () => {
    expect(interpolateLogMessage("%s and %s %%", ["a"])).toEqual({ message: "a and %s %", rest: [] });
  });

  it("answers the arguments that no placeholder took", () => {
    const data = { a: 1 };

    expect(interpolateLogMessage("to %s", ["c", data, 2])).toEqual({ message: "to c", rest: [data, 2] });
  });

  it("leaves a message without arguments as it is, %% included", () => {
    expect(interpolateLogMessage("100%% %s", [])).toEqual({ message: "100%% %s", rest: [] });
  });

  it("leaves %c and an unknown placeholder as they are", () => {
    expect(interpolateLogMessage("%c%x %s", ["a"])).toEqual({ message: "%c%x a", rest: [] });
  });
});
