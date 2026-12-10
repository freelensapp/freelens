/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MESSAGE } from "triple-beam";
import { describe, expect, it } from "vitest";
import { maxLogLineLength, parseLogEntry, truncateLogText } from "./parse-log-entry";

const validEntry = { level: "warn", message: "some message", internalMessage: "some line" };

describe("the entry a frame sends for its log file", () => {
  it.each(["error", "warn", "info", "debug", "silly"])("accepts the level %s", (level) => {
    expect(parseLogEntry({ ...validEntry, level })).toEqual({
      entry: { level, message: "some message", [MESSAGE]: "some line" },
    });
  });

  it("accepts an object without a prototype", () => {
    expect(parseLogEntry(Object.assign(Object.create(null), validEntry)).entry).toEqual({
      level: "warn",
      message: "some message",
      [MESSAGE]: "some line",
    });
  });

  it("keeps only the level, the message and the line", () => {
    const { entry } = parseLogEntry({
      ...validEntry,
      fileId: "x/lens",
      filename: "lens.log",
      [MESSAGE]: "some other line",
      level2: "error",
    });

    expect(entry).toBeDefined();
    expect(Reflect.ownKeys(entry!)).toEqual(["level", "message", MESSAGE]);
    expect(entry![MESSAGE]).toBe("some line");
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "some line"],
    ["a number", 42],
    ["an array", [validEntry]],
    ["a date", new Date()],
    ["a map", new Map(Object.entries(validEntry))],
    ["an object of a class", new (class Entry {})()],
  ])("refuses %s", (_, value) => {
    expect(parseLogEntry(value)).toEqual({ error: "the entry is not a plain object" });
  });

  it("refuses the payload of the past, which named the file", () => {
    expect(parseLogEntry({ fileId: "renderer-root-frame", entry: validEntry })).toEqual({
      error: "the level is not one of error, warn, info, debug or silly",
    });
  });

  it.each([
    ["missing", undefined],
    ["unknown", "verbose"],
    ["in capitals", "WARN"],
    ["not a string", 1],
    ["a level of Object.prototype", "toString"],
  ])("refuses a level that is %s", (_, level) => {
    expect(parseLogEntry({ ...validEntry, level })).toEqual({
      error: "the level is not one of error, warn, info, debug or silly",
    });
  });

  it.each([
    ["missing", undefined],
    ["a number", 42],
    ["null", null],
    ["an object", { toString: () => "some message" }],
  ])("refuses a message that is %s", (_, message) => {
    expect(parseLogEntry({ ...validEntry, message })).toEqual({ error: "the message is not a string" });
  });

  it.each([
    ["missing", undefined],
    ["a number", 42],
    ["null", null],
    ["an array", ["some line"]],
  ])("refuses a line that is %s", (_, internalMessage) => {
    expect(parseLogEntry({ ...validEntry, internalMessage })).toEqual({ error: "the line is not a string" });
  });

  describe("the length bound", () => {
    it("is 64 KiB", () => {
      expect(maxLogLineLength).toBe(65_536);
    });

    it("keeps a line of the bound as it is", () => {
      const line = "x".repeat(maxLogLineLength);

      expect(parseLogEntry({ ...validEntry, internalMessage: line }).entry?.[MESSAGE]).toBe(line);
    });

    it("cuts a longer line at the bound, and says how much it cut", () => {
      const line = "x".repeat(maxLogLineLength + 10);

      expect(parseLogEntry({ ...validEntry, internalMessage: line }).entry?.[MESSAGE]).toBe(
        `${"x".repeat(maxLogLineLength)} [truncated 10 characters]`,
      );
    });

    it("cuts a longer message the same way", () => {
      const message = "x".repeat(maxLogLineLength + 1);

      expect(parseLogEntry({ ...validEntry, message }).entry?.message).toBe(
        `${"x".repeat(maxLogLineLength)} [truncated 1 characters]`,
      );
    });

    it("does not cut a character of two code units in half", () => {
      const text = `${"x".repeat(maxLogLineLength - 1)}😀`;

      expect(truncateLogText(text)).toBe(`${"x".repeat(maxLogLineLength - 1)} [truncated 2 characters]`);
    });
  });
});
