/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { JsonApi, JsonApiErrorParsed } from "./json-api";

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
});
