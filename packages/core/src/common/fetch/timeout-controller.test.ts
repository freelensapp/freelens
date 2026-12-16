/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withTimeout } from "./timeout-controller";

describe("withTimeout", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts with a reason that says it timed out once the time is up", () => {
    const controller = withTimeout(1_000);

    vi.advanceTimersByTime(999);
    expect(controller.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(controller.signal.reason).toMatch(/timed out/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops its timer without aborting when the operation is done", () => {
    const controller = withTimeout(1_000);

    expect(vi.getTimerCount()).toBe(1);

    controller.done();

    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(1_000);
    expect(controller.signal.aborted).toBe(false);
  });

  it("stops its timer when it is aborted before the time is up", () => {
    const controller = withTimeout(1_000);

    controller.abort();

    expect(vi.getTimerCount()).toBe(0);
  });
});
