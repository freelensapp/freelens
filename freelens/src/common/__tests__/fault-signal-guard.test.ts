/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { faultSignals, installFaultSignalGuard } from "../fault-signal-guard";

const otherSignals = ["SIGINT", "SIGTERM", "SIGABRT"] as const;
const signals = [...faultSignals, ...otherSignals];

const nextTick = () => new Promise<void>((resolve) => process.nextTick(resolve));
const listener = () => {};

describe("installFaultSignalGuard", () => {
  let rawListeners: Map<string, ReturnType<typeof process.rawListeners>>;
  let uninstall: (() => void) | undefined;

  beforeEach(() => {
    rawListeners = new Map(signals.map((signal) => [signal, process.rawListeners(signal)]));
  });

  afterEach(() => {
    uninstall?.();
    uninstall = undefined;

    for (const signal of signals) {
      process.removeAllListeners(signal);

      for (const raw of rawListeners.get(signal) ?? []) {
        process.on(signal, raw as () => void);
      }
    }
  });

  it.each(faultSignals)("removes a listener added for %s after a tick", async (signal) => {
    uninstall = installFaultSignalGuard();

    process.on(signal, listener);
    await nextTick();

    expect(process.listeners(signal)).not.toContain(listener);
  });

  it.each(faultSignals)("removes a listener added once for %s after a tick", async (signal) => {
    uninstall = installFaultSignalGuard();

    process.once(signal, listener);
    await nextTick();

    expect(process.listeners(signal)).not.toContain(listener);
  });

  it.each(faultSignals)("removes a listener for %s that is there when it is installed", (signal) => {
    process.on(signal, listener);

    uninstall = installFaultSignalGuard();

    expect(process.listeners(signal)).not.toContain(listener);
  });

  it.each(otherSignals)("keeps a listener for %s", async (signal) => {
    process.on(signal, listener);

    uninstall = installFaultSignalGuard();

    const added = () => {};

    process.on(signal, added);
    await nextTick();

    expect(process.listeners(signal)).toEqual(expect.arrayContaining([listener, added]));
  });

  it("stops removing listeners when it is uninstalled", async () => {
    installFaultSignalGuard()();

    process.on("SIGTRAP", listener);
    await nextTick();

    expect(process.listeners("SIGTRAP")).toContain(listener);
  });
});
