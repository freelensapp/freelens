/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeToBrowserConsole } from "./browser-console-transport";

import type { LogLevel } from "@freelensapp/logger";

import type { MockInstance } from "vitest";

describe("writeToBrowserConsole", () => {
  let consoleMethods: Record<"debug" | "error" | "info" | "warn", MockInstance>;

  const write = (level: LogLevel, message: string, ...data: unknown[]) =>
    writeToBrowserConsole({ time: new Date(), level, message, data });

  beforeEach(() => {
    consoleMethods = {
      debug: vi.spyOn(console, "debug").mockImplementation(() => {}),
      error: vi.spyOn(console, "error").mockImplementation(() => {}),
      info: vi.spyOn(console, "info").mockImplementation(() => {}),
      warn: vi.spyOn(console, "warn").mockImplementation(() => {}),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes a message with no data as just the message", () => {
    write("info", "plain message");

    expect(consoleMethods.info).toHaveBeenCalledWith("plain message");
  });

  it("passes a single argument through unchanged", () => {
    const meta = { filePath: "/tmp/kubeconfig" };

    write("warn", "something happened", meta);

    expect(consoleMethods.warn).toHaveBeenCalledWith("something happened", meta);
    expect(consoleMethods.warn.mock.calls[0][1]).toBe(meta);
  });

  it("keeps an Error inspectable, and does not append its message to the message", () => {
    const error = new Error("boom");

    write("error", "request failed", error);

    expect(consoleMethods.error).toHaveBeenCalledWith("request failed", error);
    expect(consoleMethods.error.mock.calls[0][1]).toBe(error);
  });

  it("passes several arguments as they are, without merging them", () => {
    write("error", "scaling failed", { replicas: 3 }, { namespace: "default" }, 42, null);

    expect(consoleMethods.error).toHaveBeenCalledWith(
      "scaling failed",
      { replicas: 3 },
      { namespace: "default" },
      42,
      null,
    );
  });

  it("leaves the placeholders to the console", () => {
    write("info", "connected to %s", "cluster-a");

    expect(consoleMethods.info).toHaveBeenCalledWith("connected to %s", "cluster-a");
  });

  it.each([
    ["error", "error"],
    ["warn", "warn"],
    ["info", "info"],
    ["debug", "debug"],
    ["silly", "debug"],
  ] as const)("maps the %s level onto console.%s", (level, method) => {
    write(level, "a message");

    expect(consoleMethods[method]).toHaveBeenCalledWith("a message");
  });
});
