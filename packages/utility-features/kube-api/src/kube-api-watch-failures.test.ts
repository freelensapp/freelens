/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { flushPromises } from "@freelensapp/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PodApi } from "./endpoints";
import { KubeJsonApi } from "./kube-json-api";
import { createMockResponseFromStream, createMockResponseFromString, MockResponseStream } from "./mock-responses";

import type { Fetch as JsonApiFetch, FetchResponse as Response } from "@freelensapp/json-api";
import type { Logger } from "@freelensapp/logger";

import type { Mock } from "vitest";

const podEvent = (namespace: string, resourceVersion: string) =>
  `${JSON.stringify({
    type: "ADDED",
    object: {
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "foobar", namespace, resourceVersion, uid: `uid-${resourceVersion}` },
    },
  })}\n`;

describe("KubeApi.watch() logging a failing watch", () => {
  let logger: { [K in keyof Logger]: Mock<Logger[K]> };
  let respond: (url: string) => Response | Promise<Response>;
  let fetchMock: Mock<JsonApiFetch>;
  let api: PodApi;
  let streams: MockResponseStream[];

  const failWith = (status: number) => {
    respond = (url) => createMockResponseFromString(url, "", status);
  };

  const connectWithStream = () => {
    const stream = new MockResponseStream();

    streams.push(stream);
    respond = (url) => createMockResponseFromStream(url, stream);

    return stream;
  };

  // Starts a watch as the store does: a new call, so a new `watchId`, for
  // every retry.
  const watch = async (namespace: string, abortController?: AbortController) => {
    const stop = api.watch({ namespace, timeout: 0, abortController });

    await flushPromises();

    return stop;
  };

  const warnings = () => logger.warn.mock.calls.map(([message]) => message);
  const repeats = () => logger.debug.mock.calls.filter(([message]) => message.endsWith("(repeated)"));

  beforeEach(() => {
    logger = {
      debug: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      silly: vi.fn(),
      warn: vi.fn(),
    };
    streams = [];
    respond = () => {
      throw new Error("no response set");
    };
    fetchMock = vi.fn<JsonApiFetch>(async (url) => respond(String(url)));

    const kubeJsonApi = new KubeJsonApi(
      { fetch: fetchMock, logger },
      { apiBase: "/api-kube", serverAddress: "http://127.0.0.1:9999" },
    );

    api = new PodApi({
      logDebug: logger.debug,
      logError: logger.error,
      logInfo: logger.info,
      logWarn: logger.warn,
      maybeKubeApi: kubeJsonApi,
    });
  });

  afterEach(() => {
    for (const stream of streams) {
      stream.end();
    }
    vi.useRealTimers();
  });

  describe("when a watch fails repeatedly with the same status", () => {
    beforeEach(async () => {
      failWith(500);
      await watch("default");
      await watch("default");
      await watch("default");
    });

    it("logs the first failure at warn", () => {
      expect(warnings()).toEqual(["watch (pod-1) error response /api/v1/namespaces/default/pods?watch=1"]);
      expect(logger.warn).toHaveBeenCalledWith(expect.any(String), { status: 500 });
    });

    it("logs the repeats at debug only", () => {
      expect(repeats().map(([message]) => message)).toEqual([
        "watch (pod-2) error response /api/v1/namespaces/default/pods?watch=1 (repeated)",
        "watch (pod-3) error response /api/v1/namespaces/default/pods?watch=1 (repeated)",
      ]);
      expect(logger.info).not.toHaveBeenCalled();
    });

    describe("when the watch receives an event", () => {
      beforeEach(async () => {
        const stream = connectWithStream();

        await watch("default");
        stream.push(podEvent("default", "1"));
        await flushPromises();
        stream.push(podEvent("default", "2"));
        await flushPromises();
      });

      it("logs one recovery at info with the number of failures left out at warn", () => {
        expect(logger.info.mock.calls).toEqual([
          ["watch (pod-4) recovered /api/v1/namespaces/default/pods?watch=1", { repeatedFailuresLoggedAtDebug: 2 }],
        ]);
      });

      it("logs the next failure at warn again", async () => {
        failWith(500);
        await watch("default");

        expect(warnings()).toHaveLength(2);
        expect(warnings()[1]).toMatch(/^watch \(pod-5\) error response /);
      });
    });

    describe("when the watch is accepted but no event arrives yet", () => {
      beforeEach(async () => {
        connectWithStream();
        await watch("default");
      });

      it("does not log a recovery yet", () => {
        expect(logger.info).not.toHaveBeenCalled();
      });
    });

    describe("when the watch's stream ends without an error", () => {
      beforeEach(async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        const stream = connectWithStream();

        await watch("default");
        stream.end();
        await flushPromises();
      });

      it("logs the recovery", () => {
        expect(logger.info).toHaveBeenCalledWith("watch (pod-4) recovered /api/v1/namespaces/default/pods?watch=1", {
          repeatedFailuresLoggedAtDebug: 2,
        });
      });
    });

    describe("when it then fails with a different status", () => {
      beforeEach(async () => {
        failWith(503);
        await watch("default");
      });

      it("logs the different failure at warn", () => {
        expect(logger.warn.mock.calls.map(([, data]) => data)).toEqual([{ status: 500 }, { status: 503 }]);
      });

      it("logs a repeat of it at debug only", async () => {
        await watch("default");

        expect(logger.warn).toHaveBeenCalledTimes(2);
        expect(repeats()).toHaveLength(3);
      });
    });
  });

  describe("when the watches of two namespaces fail at once", () => {
    beforeEach(async () => {
      failWith(403);
      await watch("one");
      await watch("two");
      await watch("one");
      await watch("two");
    });

    it("logs the first failure of each at warn", () => {
      expect(warnings()).toEqual([
        "watch (pod-1) error response /api/v1/namespaces/one/pods?watch=1",
        "watch (pod-2) error response /api/v1/namespaces/two/pods?watch=1",
      ]);
    });

    it("logs the repeats of each at debug only", () => {
      expect(repeats().map(([message]) => message)).toEqual([
        "watch (pod-3) error response /api/v1/namespaces/one/pods?watch=1 (repeated)",
        "watch (pod-4) error response /api/v1/namespaces/two/pods?watch=1 (repeated)",
      ]);
    });

    it("a recovery of one namespace leaves the other failing", async () => {
      const stream = connectWithStream();

      await watch("one");
      stream.push(podEvent("one", "1"));
      await flushPromises();

      failWith(403);
      await watch("two");

      expect(logger.info).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledTimes(2);
    });
  });

  describe("when a failing watch stops", () => {
    it("logs the next failure of a new watch at warn", async () => {
      const abortController = new AbortController();

      failWith(500);
      await watch("default", abortController);
      await watch("default", abortController);
      abortController.abort();

      await watch("default");

      expect(logger.warn).toHaveBeenCalledTimes(2);
      expect(repeats()).toHaveLength(1);
      expect(logger.info).not.toHaveBeenCalled();
    });
  });

  describe("when the stream of an accepted watch keeps breaking", () => {
    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      const first = connectWithStream();

      await watch("default");
      first.destroy();
      await flushPromises();

      for (let retry = 0; retry < 2; retry += 1) {
        const next = connectWithStream();

        // The watch starts again on its own, with the same `watchId`.
        vi.advanceTimersByTime(1000);
        await flushPromises();
        next.destroy();
        await flushPromises();
      }
    });

    it("requests the watch three times", () => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("logs the stream error once at warn, and no recovery", () => {
      expect(warnings()).toEqual(["watch (pod-1) stream error /api/v1/namespaces/default/pods?watch=1"]);
      expect(repeats()).toHaveLength(2);
      expect(logger.info).not.toHaveBeenCalled();
    });
  });

  describe("when the request of a watch keeps throwing", () => {
    beforeEach(async () => {
      respond = () => {
        throw new TypeError("fetch failed");
      };
      await watch("default");
      await watch("default");
    });

    it("logs the first at error and the repeat at debug only", () => {
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(
        "watch (pod-1) threw /api/v1/namespaces/default/pods?watch=1",
        expect.any(TypeError),
      );
      expect(repeats()).toHaveLength(1);
    });
  });
});
