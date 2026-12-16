/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getStatusCode, JsonApi, JsonApiErrorParsed } from "./json-api";

import type { Logger } from "@freelensapp/logger";

import type { Mocked } from "vitest";

import type { FetchResponse } from "./fetch";

const createResponse = (text: string, status = 200, contentType?: string): FetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "OK",
  headers: {
    get: (name) => (name.toLowerCase() === "content-type" ? (contentType ?? null) : null),
  },
  body: null,
  text: async () => text,
  json: async () => JSON.parse(text),
  arrayBuffer: async () => new ArrayBuffer(0),
});

const mebibyte = 1024 * 1024;
const responseBodyLimit = 256 * mebibyte;

interface StreamedResponse {
  response: FetchResponse;
  body: ReadableStream<Uint8Array>;
  /** How many chunks the stream gave. */
  pulls: () => number;
  /** Whether the stream was cancelled. */
  cancelled: () => boolean;
}

/**
 * A response whose body is a stream of the given chunks. A chunk is given by reference, so a
 * body of many chunks that are the same buffer holds that buffer only once.
 */
const createStreamedResponse = (
  chunks: Iterable<Uint8Array>,
  { status = 200, contentType, contentLength }: { status?: number; contentType?: string; contentLength?: number } = {},
): StreamedResponse => {
  const iterator = chunks[Symbol.iterator]();
  let pulls = 0;
  let cancelled = false;
  const headers: Record<string, string | undefined> = {
    "content-type": contentType,
    "content-length": contentLength === undefined ? undefined : String(contentLength),
  };
  const body = new ReadableStream<Uint8Array>(
    {
      pull: (controller) => {
        const next = iterator.next();

        if (next.done) {
          controller.close();
        } else {
          pulls += 1;
          controller.enqueue(next.value);
        }
      },
      cancel: () => {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const fail = async (): Promise<never> => {
    throw new Error("the body is read through its stream");
  };

  return {
    response: {
      ok: status >= 200 && status < 300,
      status,
      statusText: "OK",
      headers: {
        get: (name) => headers[name.toLowerCase()] ?? null,
      },
      body,
      text: fail,
      json: fail,
      arrayBuffer: fail,
    },
    body,
    pulls: () => pulls,
    cancelled: () => cancelled,
  };
};

/** The same chunk `count` times. */
function* repeat(chunk: Uint8Array, count: number): Generator<Uint8Array> {
  for (let i = 0; i < count; i += 1) {
    yield chunk;
  }
}

describe("JsonApi", () => {
  let logger: Mocked<Logger>;
  let response: FetchResponse;
  let api: JsonApi;

  beforeEach(() => {
    logger = {
      debug: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      silly: vi.fn(),
      warn: vi.fn(),
    };

    api = new JsonApi(
      {
        fetch: vi.fn(async () => response),
        logger,
      },
      {
        apiBase: "/api",
        serverAddress: "http://127.0.0.1:9999",
      },
    );
  });

  it("passes an empty successful response body through for callers to interpret", async () => {
    response = createResponse("");

    await expect(api.get("/items")).resolves.toEqual({});
  });

  it("passes an empty successful JSON response body through for callers to interpret", async () => {
    response = createResponse("", 200, "application/json");

    await expect(api.get("/items")).resolves.toEqual({});
  });

  describe("given a JSON content type", () => {
    it.each(["application/json", "application/json; charset=utf-8", "application/merge-patch+json"])(
      "parses the body of %s",
      async (contentType) => {
        response = createResponse('{"kind":"PodList","items":[]}', 200, contentType);

        await expect(api.get("/items")).resolves.toEqual({ kind: "PodList", items: [] });
      },
    );

    it("fails a successful response whose body does not parse, by its status and length", async () => {
      const body = '{"kind":"PodList","items":[{"metadata":{"name":"cut-off';

      response = createResponse(body, 200, "application/json");

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(error).toBeInstanceOf(JsonApiErrorParsed);
      expect(String(error)).toBe(
        `Response with status 200 has a JSON content type, but its body of ${body.length} characters is not valid JSON`,
      );
    });

    it("emits the failure of a body that does not parse on onError", async () => {
      const onError = vi.fn();

      api.onError.addListener(onError);
      response = createResponse("{", 200, "application/json");

      await expect(api.get("/items")).rejects.toBeInstanceOf(JsonApiErrorParsed);
      expect(onError).toHaveBeenCalledWith(expect.any(JsonApiErrorParsed), response);
    });

    it("fails a failed response whose body does not parse with the start of its body", async () => {
      response = createResponse("upstream connect error", 503, "application/json");

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(String(error)).toBe(
        "Response with status 503 has a JSON content type, but its body of 22 characters is not valid JSON: upstream connect error",
      );
    });

    it("quotes at most 200 characters of a failed response whose body does not parse", async () => {
      const body = `<html>${"x".repeat(1_000)}`;

      response = createResponse(body, 502, "application/json");

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(String(error)).toBe(
        `Response with status 502 has a JSON content type, but its body of ${body.length} characters is not valid JSON: ${body.slice(0, 200)}…`,
      );
    });

    it("keeps the message of a Kubernetes Status in a failed response", async () => {
      response = createResponse(
        JSON.stringify({ kind: "Status", message: "pods is forbidden", code: 422 }),
        422,
        "application/json",
      );

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(String(error)).toBe("pods is forbidden");
    });
  });

  describe("given a content type that is not JSON", () => {
    it("returns the text of text/plain, as the API server sends pod logs, even when it looks like JSON", async () => {
      response = createResponse('{"level":"info","msg":"started"}\n', 200, "text/plain");

      await expect(api.get("/pods/some-pod/log")).resolves.toBe('{"level":"info","msg":"started"}\n');
    });

    it("returns the text of a body that does not parse", async () => {
      response = createResponse("some log line\n", 200, "text/plain; charset=utf-8");

      await expect(api.get("/pods/some-pod/log")).resolves.toBe("some log line\n");
    });

    it("rejects a failed response with its text as the message", async () => {
      response = createResponse("Cluster missing", 400, "text/plain");

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(String(error)).toBe("Cluster missing");
    });
  });

  describe("given no content type", () => {
    it("parses a body that parses", async () => {
      response = createResponse('{"some":"data"}');

      await expect(api.get("/items")).resolves.toEqual({ some: "data" });
    });

    it("returns the text of a body that does not parse", async () => {
      response = createResponse("Oops, something went wrong.");

      await expect(api.get("/items")).resolves.toBe("Oops, something went wrong.");
    });
  });

  describe("reading the body", () => {
    const chunk = new Uint8Array(16 * mebibyte).fill(0x61);
    const chunksInLimit = responseBodyLimit / chunk.byteLength;
    const tooLargeMessage =
      "Response with status 200 was not read, because its body is larger than the limit of 256 MiB";

    it("returns a body of exactly the limit", async () => {
      const streamed = createStreamedResponse(repeat(chunk, chunksInLimit), { contentType: "text/plain" });

      response = streamed.response;

      const data = await api.get("/pods/some-pod/log");

      expect(typeof data).toBe("string");
      expect((data as unknown as string).length).toBe(responseBodyLimit);
      expect(streamed.cancelled()).toBe(false);
    });

    it("cancels a body over the limit once the limit is exceeded, and rejects by the status and the limit", async () => {
      const streamed = createStreamedResponse(
        [...repeat(chunk, chunksInLimit), new Uint8Array([0x61]), ...repeat(chunk, 100)],
        { contentType: "application/json" },
      );

      response = streamed.response;

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(error).toBeInstanceOf(JsonApiErrorParsed);
      expect(String(error)).toBe(tooLargeMessage);
      expect(streamed.cancelled()).toBe(true);
      expect(streamed.pulls()).toBe(chunksInLimit + 1);
    });

    it("rejects a body over the limit whatever its status", async () => {
      response = createStreamedResponse(repeat(chunk, chunksInLimit + 1), { status: 500 }).response;

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(String(error)).toBe(
        "Response with status 500 was not read, because its body is larger than the limit of 256 MiB",
      );
    });

    it("rejects a content-length over the limit without reading the body, and cancels it", async () => {
      const streamed = createStreamedResponse(repeat(chunk, 1), {
        contentType: "application/json",
        contentLength: responseBodyLimit + 1,
      });
      const getReader = vi.spyOn(streamed.body, "getReader");

      response = streamed.response;

      const error = await api.get("/items").catch((error: unknown) => error);

      expect(error).toBeInstanceOf(JsonApiErrorParsed);
      expect(String(error)).toBe(tooLargeMessage);
      expect(getReader).not.toHaveBeenCalled();
      expect(streamed.pulls()).toBe(0);
      expect(streamed.cancelled()).toBe(true);
    });

    it("reads a body whose content-length is the limit", async () => {
      response = createStreamedResponse([new TextEncoder().encode('{"kind":"PodList","items":[]}')], {
        contentType: "application/json",
        contentLength: responseBodyLimit,
      }).response;

      await expect(api.get("/items")).resolves.toEqual({ kind: "PodList", items: [] });
    });

    it("emits a body over the limit on onError and logs it without a body", async () => {
      const onError = vi.fn();

      api.onError.addListener(onError);
      response = createStreamedResponse(repeat(chunk, 1), { contentLength: responseBodyLimit + 1 }).response;

      await expect(api.get("/items")).rejects.toBeInstanceOf(JsonApiErrorParsed);
      expect(onError).toHaveBeenCalledWith(expect.any(JsonApiErrorParsed), response);
      expect(logger.debug).toHaveBeenCalledWith("[JSON-API] request GET http://127.0.0.1:9999/api/items", {
        status: 200,
        bodyLength: undefined,
      });
    });

    it("decodes a character split between two chunks whole", async () => {
      const bytes = new TextEncoder().encode('{"name":"zażółć 🚀"}');
      const split = bytes.indexOf(0xc5) + 1; // inside the two bytes of "ż"
      const emoji = bytes.indexOf(0xf0) + 2; // inside the four bytes of the rocket

      response = createStreamedResponse(
        [bytes.subarray(0, split), bytes.subarray(split, emoji), bytes.subarray(emoji)],
        { contentType: "application/json" },
      ).response;

      await expect(api.get("/items")).resolves.toEqual({ name: "zażółć 🚀" });
    });

    it("rejects with the error of a body cut off while it is read", async () => {
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(new TextEncoder().encode('{"kind":"PodList","items":['));
          controller.error(new TypeError("terminated"));
        },
      });

      response = { ...createResponse("", 200, "application/json"), body };

      await expect(api.get("/items")).rejects.toThrow("terminated");
    });

    it("reads a response without a body stream with text()", async () => {
      response = createResponse('{"some":"data"}', 200, "application/json");

      const text = vi.spyOn(response, "text");

      await expect(api.get("/items")).resolves.toEqual({ some: "data" });
      expect(text).toHaveBeenCalled();
    });
  });

  describe("logging", () => {
    const largeBody = `{"kind":"PodList","items":[${'{"metadata":{"name":"some-pod"}},'.repeat(10_000)}`;

    const expectBodyNotLogged = (body: string) => {
      for (const call of logger.debug.mock.calls) {
        expect(JSON.stringify(call).length).toBeLessThan(1_000);
        expect(JSON.stringify(call)).not.toContain("some-pod");
      }

      expect(logger.debug).toHaveBeenCalledWith("[JSON-API] request GET http://127.0.0.1:9999/api/items", {
        status: expect.any(Number),
        bodyLength: body.length,
      });
    };

    it("logs a successful response by its status and length, not by its body", async () => {
      const body = `${largeBody.slice(0, -1)}]}`;

      response = createResponse(body, 200, "application/json");

      await expect(api.get("/items")).resolves.toMatchObject({ kind: "PodList" });
      expectBodyNotLogged(body);
      expect(logger.debug).toHaveBeenCalledWith(expect.any(String), { status: 200, bodyLength: body.length });
    });

    it("logs a cut-off JSON response by its status and length, not by its body", async () => {
      response = createResponse(largeBody, 200, "application/json");

      await expect(api.get("/items")).rejects.toBeInstanceOf(JsonApiErrorParsed);
      expectBodyNotLogged(largeBody);
    });

    it("logs a cut-off response without a content type by its status and length, not by its body", async () => {
      response = createResponse(largeBody);

      await expect(api.get("/items")).resolves.toBe(largeBody);
      expectBodyNotLogged(largeBody);
    });

    it("logs a failed response by its status and length, not by its body", async () => {
      const body = JSON.stringify({ kind: "Status", message: `some-pod ${"x".repeat(100_000)}`, code: 500 });

      response = createResponse(body, 500, "application/json");

      await expect(api.get("/items")).rejects.toBeInstanceOf(JsonApiErrorParsed);
      expectBodyNotLogged(body);
      expect(logger.debug).toHaveBeenCalledWith(expect.any(String), { status: 500, bodyLength: body.length });
    });
  });

  describe("the status of a failed request", () => {
    const rejectionOf = (request: Promise<unknown>) =>
      request.then(
        () => {
          throw new Error("the request resolved");
        },
        (error: unknown) => error,
      );

    it("gives a 500 with a text body its HTTP status", async () => {
      response = createResponse("upstream connect error", 500, "text/plain");

      const error = await rejectionOf(api.get("/items"));

      expect(error).toBeInstanceOf(JsonApiErrorParsed);
      expect((error as JsonApiErrorParsed).status).toBe(500);
      expect((error as JsonApiErrorParsed).code).toBe(500);
      expect(String(error)).toBe("upstream connect error");
      expect(getStatusCode(error)).toBe(500);
    });

    it("gives a 404 with an empty body its HTTP status", async () => {
      response = createResponse("", 404, "application/json");

      const error = await rejectionOf(api.get("/items"));

      expect(error).toBeInstanceOf(JsonApiErrorParsed);
      expect((error as JsonApiErrorParsed).status).toBe(404);
      expect((error as JsonApiErrorParsed).code).toBe(404);
      expect(getStatusCode(error)).toBe(404);
    });

    it("gives a Status 404 the code of the Status", async () => {
      response = createResponse(
        JSON.stringify({
          kind: "Status",
          message: 'examples.example.com "foo" not found',
          reason: "NotFound",
          code: 404,
        }),
        404,
        "application/json",
      );

      const error = await rejectionOf(api.get("/items"));

      expect(error).toBeInstanceOf(JsonApiErrorParsed);
      expect((error as JsonApiErrorParsed).status).toBe(404);
      expect((error as JsonApiErrorParsed).code).toBe(404);
      expect(getStatusCode(error)).toBe(404);
    });

    it("prefers the code of the Status to the HTTP status", async () => {
      response = createResponse(
        JSON.stringify({ kind: "Status", message: "gone", code: 410 }),
        400,
        "application/json",
      );

      const error = await rejectionOf(api.get("/items"));

      expect((error as JsonApiErrorParsed).status).toBe(400);
      expect((error as JsonApiErrorParsed).code).toBe(410);
      expect(getStatusCode(error)).toBe(410);
    });

    it("gives a body that is not valid JSON its HTTP status", async () => {
      response = createResponse("<html>Bad Gateway</html>", 502, "application/json");

      const error = await rejectionOf(api.get("/items"));

      expect((error as JsonApiErrorParsed).status).toBe(502);
      expect(getStatusCode(error)).toBe(502);
    });

    it("keeps rejecting a GET answered 403 with a Status with the Status itself", async () => {
      const status = { kind: "Status", message: "pods is forbidden", reason: "Forbidden", code: 403 };

      response = createResponse(JSON.stringify(status), 403, "application/json");

      const error = await rejectionOf(api.get("/items"));

      expect(error).toEqual(status);
      expect(getStatusCode(error)).toBe(403);
    });

    it("keeps rejecting a GET answered 403 with text with the text, which has no status code", async () => {
      response = createResponse("Forbidden by the proxy", 403, "text/plain");

      const error = await rejectionOf(api.get("/items"));

      expect(error).toBe("Forbidden by the proxy");
      expect(getStatusCode(error)).toBeUndefined();
    });

    it("gives a request that is aborted before an answer no status code", async () => {
      const aborted = new JsonApi(
        {
          fetch: vi.fn(async () => {
            throw new DOMException("This operation was aborted", "AbortError");
          }),
          logger,
        },
        { apiBase: "/api", serverAddress: "http://127.0.0.1:9999" },
      );

      const error = await rejectionOf(aborted.get("/items"));

      expect(error).toBeInstanceOf(DOMException);
      expect(getStatusCode(error)).toBeUndefined();
    });

    it("gives a request that gets no answer no status code", async () => {
      const unanswered = new JsonApi(
        {
          fetch: vi.fn(async () => {
            throw new TypeError("fetch failed", {
              cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
            });
          }),
          logger,
        },
        { apiBase: "/api", serverAddress: "http://127.0.0.1:9999" },
      );

      const error = await rejectionOf(unanswered.get("/items"));

      expect(getStatusCode(error)).toBeUndefined();
    });
  });
});

describe("JsonApiErrorParsed", () => {
  it("can still be made without a status, which then has none", () => {
    const error = new JsonApiErrorParsed({ message: "Something failed" }, ["Something failed"]);

    expect(error.status).toBeUndefined();
    expect(error.code).toBeUndefined();
    expect(String(error)).toBe("Something failed");
  });

  it("keeps the code it was made with", () => {
    const error = new JsonApiErrorParsed({ code: 409, message: "Conflict" }, ["Conflict"]);

    expect(error.status).toBeUndefined();
    expect(error.code).toBe(409);
  });

  it("is aborted by the code of an abort, which getStatusCode does not give as a status", () => {
    const error = new JsonApiErrorParsed(new DOMException("aborted", "AbortError"), ["aborted"]);

    expect(error.isAborted).toBe(true);
    expect(getStatusCode(error)).toBeUndefined();
  });
});

describe("getStatusCode", () => {
  it("reads a JsonApiErrorParsed in the cause of an Error", () => {
    const cause = new JsonApiErrorParsed({}, ["Not Found"], 404);

    expect(getStatusCode(new Error("Failed to load /api/v1/pods", { cause }))).toBe(404);
  });

  it("reads a Status in the cause of the cause of an Error", () => {
    const status = { kind: "Status", message: "pods is forbidden", code: 403 };
    const error = new Error("outer", { cause: new Error("Failed to load /api/v1/pods", { cause: status }) });

    expect(getStatusCode(error)).toBe(403);
  });

  it("gives undefined for an Error without a status in its causes", () => {
    expect(getStatusCode(new Error("outer", { cause: new Error("inner") }))).toBeUndefined();
  });

  it("gives undefined for a cycle of causes", () => {
    const first = new Error("first");
    const second = new Error("second", { cause: first });

    first.cause = second;

    expect(getStatusCode(first)).toBeUndefined();
  });

  it.each([
    ["a string", "Forbidden"],
    ["a number", 404],
    ["undefined", undefined],
    ["null", null],
    ["an object with a code but no Status kind", { code: 404 }],
    ["a Status without a numeric code", { kind: "Status", code: "404" }],
    ["a DOMException, whose code is not an HTTP status", new DOMException("aborted", "AbortError")],
  ])("gives undefined for %s", (_, error) => {
    expect(getStatusCode(error)).toBeUndefined();
  });
});
