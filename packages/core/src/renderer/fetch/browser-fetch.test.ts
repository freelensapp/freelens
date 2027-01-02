/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import browserFetchInjectable from "./browser-fetch.injectable";

import type { Fetch } from "@freelensapp/json-api";

const url = "https://some-cluster-id.renderer.freelens.app:12345/api-kube/version";

describe("browserFetch", () => {
  const chromiumFetch = vi.fn();
  let browserFetch: Fetch;

  beforeEach(() => {
    vi.stubGlobal("fetch", chromiumFetch);

    const di = getDiForUnitTesting();

    di.permitSideEffects(browserFetchInjectable);
    browserFetch = di.inject(browserFetchInjectable);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    chromiumFetch.mockReset();
  });

  it("asks for no cache, so that equal requests do not wait for each other", async () => {
    await browserFetch(url);

    expect(chromiumFetch).toHaveBeenCalledExactlyOnceWith(url, { cache: "no-store" });
  });

  it("passes on the rest of the request as it is", async () => {
    const init = {
      method: "PATCH",
      headers: { "content-type": "application/merge-patch+json" },
      body: new TextEncoder().encode("{}"),
      signal: new AbortController().signal,
    } as const;

    await browserFetch(url, init);

    const [, passed] = chromiumFetch.mock.calls[0];

    expect(passed).toEqual({ ...init, cache: "no-store" });
    expect(passed.body).toBe(init.body);
    expect(passed.signal).toBe(init.signal);
  });
});
