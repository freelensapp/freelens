/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getEventListeners } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import lensFetchInjectable from "./fetch/lens-fetch.injectable";
import { getDiForUnitTesting } from "./getDiForUnitTesting";
import k8sRequestInjectable from "./k8s-request.injectable";

import type { K8sRequest } from "./k8s-request.injectable";

const fakeResponse = (status: number, statusText: string, body: string, json: unknown = {}) =>
  ({
    status,
    statusText,
    text: async () => body,
    json: async () => json,
  }) as never;

describe("k8sRequest", () => {
  let k8sRequest: K8sRequest;
  let response: unknown;
  let fetchInit: RequestInit | undefined;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const di = getDiForUnitTesting();

    di.override(
      lensFetchInjectable,
      () =>
        (async (_url: string, init?: RequestInit) => {
          fetchInit = init;

          if (response instanceof Error) {
            throw response;
          }

          return response;
        }) as never,
    );

    k8sRequest = di.inject(k8sRequestInjectable);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the json of a successful response", async () => {
    response = fakeResponse(200, "OK", "", { gitVersion: "v1.33.0" });

    await expect(k8sRequest({ id: "some-cluster-id" }, "/version")).resolves.toEqual({ gitVersion: "v1.33.0" });
  });

  it("rejects a failed response with the status and the reason given by the proxy", async () => {
    const reason = "getting credentials: exec: executable kubelogin failed with exit code 1";

    response = fakeResponse(500, "Internal Server Error", `${reason}\n`);

    await expect(k8sRequest({ id: "some-cluster-id" }, "/version")).rejects.toMatchObject({
      statusCode: 500,
      error: reason,
      message: `Failed to get /version for clusterId=some-cluster-id: ${reason}`,
    });
  });

  it("falls back to the status text when the failed response has no body", async () => {
    response = fakeResponse(502, "Bad Gateway", "");

    await expect(k8sRequest({ id: "some-cluster-id" }, "/version")).rejects.toMatchObject({
      statusCode: 502,
      error: "Bad Gateway",
      message: "Failed to get /version for clusterId=some-cluster-id: Bad Gateway",
    });
  });

  describe("leaves no timer pending", () => {
    it("after a request that succeeds", async () => {
      response = fakeResponse(200, "OK", "", { gitVersion: "v1.33.0" });

      await k8sRequest({ id: "some-cluster-id" }, "/version");

      expect(vi.getTimerCount()).toBe(0);
    });

    it("after a request that is answered with a failure", async () => {
      response = fakeResponse(500, "Internal Server Error", "some reason");

      await k8sRequest({ id: "some-cluster-id" }, "/version").catch(() => {});

      expect(vi.getTimerCount()).toBe(0);
    });

    it("after a request that gets no response", async () => {
      response = new Error("connect ECONNREFUSED");

      await expect(k8sRequest({ id: "some-cluster-id" }, "/version")).rejects.toThrow("ECONNREFUSED");

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("still gives up a request whose body does not arrive within the timeout", async () => {
    response = {
      status: 200,
      statusText: "OK",
      // a body that ends only when the signal of the request aborts, as undici's does
      json: async () =>
        new Promise((_resolve, reject) => {
          fetchInit?.signal?.addEventListener("abort", () => reject(fetchInit?.signal?.reason));
        }),
    };

    const settled = k8sRequest({ id: "some-cluster-id" }, "/version", { timeout: 1_000 }).catch((reason) => reason);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(String(await settled)).toMatch(/timed out/);
  });

  describe("given a signal of the caller", () => {
    it("aborts the request when the signal aborts", async () => {
      response = {
        status: 200,
        statusText: "OK",
        json: async () =>
          new Promise((_resolve, reject) => {
            fetchInit?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      };

      const controller = new AbortController();
      const settled = k8sRequest({ id: "some-cluster-id" }, "/version", { signal: controller.signal }).catch(
        (reason) => reason,
      );

      await vi.advanceTimersByTimeAsync(0);
      controller.abort();

      expect(String(await settled)).toMatch(/aborted/);
    });

    it("rejects without a fetch when the signal aborted before the call", async () => {
      const controller = new AbortController();

      fetchInit = undefined;
      response = fakeResponse(200, "OK", "", {});
      controller.abort();

      await expect(
        k8sRequest({ id: "some-cluster-id" }, "/version", { signal: controller.signal }),
      ).rejects.toMatchObject({ name: "AbortError" });

      expect(fetchInit).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);
      expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
    });

    it("does not collect a listener on a signal used for many requests", async () => {
      const controller = new AbortController();

      response = fakeResponse(200, "OK", "", {});

      for (let i = 0; i < 10; i++) {
        await k8sRequest({ id: "some-cluster-id" }, "/version", { signal: controller.signal });
      }

      response = fakeResponse(500, "Internal Server Error", "some reason");

      for (let i = 0; i < 10; i++) {
        await k8sRequest({ id: "some-cluster-id" }, "/version", { signal: controller.signal }).catch(() => {});
      }

      expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
    });
  });
});
