/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getEventListeners } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fetchInjectable from "../../../common/fetch/fetch.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import validateWeblinkInjectable from "./validate-weblink.injectable";

import type { ValidateWeblink } from "./validate-weblink.injectable";

const url = "https://example.com";

describe("validateWeblink", () => {
  let validateWeblink: ValidateWeblink;
  let respond: () => Promise<unknown>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const di = getDiForUnitTesting();

    di.unoverride(validateWeblinkInjectable);
    di.permitSideEffects(validateWeblinkInjectable);
    di.override(fetchInjectable, () => (async () => respond()) as never);

    validateWeblink = di.inject(validateWeblinkInjectable);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("leaves no timer pending after a link that answers", async () => {
    respond = async () => ({ status: 200 });

    expect(await validateWeblink(url, new AbortController().signal)).toBe("available");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer pending after a link that does not answer", async () => {
    respond = async () => {
      throw new Error("fetch failed");
    };

    expect(await validateWeblink(url, new AbortController().signal)).toBe("unavailable");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not collect a listener on the signal of a link checked many times", async () => {
    const controller = new AbortController();

    respond = async () => ({ status: 200 });

    for (let i = 0; i < 10; i++) {
      await validateWeblink(url, controller.signal);
    }

    respond = async () => {
      throw new Error("fetch failed");
    };

    for (let i = 0; i < 10; i++) {
      await validateWeblink(url, controller.signal);
    }

    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });
});
