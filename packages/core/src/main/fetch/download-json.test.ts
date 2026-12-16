/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../getDiForUnitTesting";
import downloadJsonInjectable from "./download-json.injectable";
import proxyFetchInjectable from "./proxy-fetch.injectable";

import type { DownloadJson } from "./download-json.injectable";

const url = "https://example.com/some.json";

describe("download-json", () => {
  let downloadJson: DownloadJson;
  let fetchInit: RequestInit | undefined;
  let respond: () => Promise<unknown>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const di = getDiForUnitTesting();

    di.override(
      proxyFetchInjectable,
      () =>
        (async (_url: string, init?: RequestInit) => {
          fetchInit = init;

          return respond();
        }) as never,
    );

    downloadJson = di.inject(downloadJsonInjectable);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("leaves no timer pending after a download that succeeds", async () => {
    respond = async () => ({ status: 200, json: async () => ({ some: "json" }) });

    expect(await downloadJson(url, { timeout: 1_000 })).toEqual({
      callWasSuccessful: true,
      response: { some: "json" },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer pending after a download that is answered with a failure", async () => {
    respond = async () => ({ status: 404, statusText: "Not Found" });

    expect(await downloadJson(url, { timeout: 1_000 })).toEqual({ callWasSuccessful: false, error: "404: Not Found" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timer pending after a download that gets no response", async () => {
    respond = async () => {
      throw new Error("fetch failed");
    };

    expect(await downloadJson(url, { timeout: 1_000 })).toEqual({ callWasSuccessful: false, error: "fetch failed" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("still gives up a download whose body does not arrive within the timeout", async () => {
    respond = async () => ({
      status: 200,
      json: async () =>
        new Promise((_resolve, reject) => {
          fetchInit?.signal?.addEventListener("abort", () => reject(fetchInit?.signal?.reason));
        }),
    });

    const result = downloadJson(url, { timeout: 1_000 });

    await vi.advanceTimersByTimeAsync(1_000);

    expect(await result).toEqual({ callWasSuccessful: false, error: expect.stringMatching(/timed out/) });
  });
});
