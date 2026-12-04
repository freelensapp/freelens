/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import { JsonApi } from "./json-api";

import type { FetchResponse } from "./fetch";

const createResponse = (text: string, status = 200): FetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "OK",
  headers: {
    get: () => null,
  },
  body: null,
  text: async () => text,
  json: async () => JSON.parse(text),
  arrayBuffer: async () => new ArrayBuffer(0),
});

describe("JsonApi", () => {
  it("passes an empty successful response body through for callers to interpret", async () => {
    const api = new JsonApi(
      {
        fetch: vi.fn(async () => createResponse("")),
        logger: {
          debug: vi.fn(),
          error: vi.fn(),
          info: vi.fn(),
          silly: vi.fn(),
          warn: vi.fn(),
        },
      },
      {
        apiBase: "/api",
        serverAddress: "http://127.0.0.1:9999",
      },
    );

    await expect(api.get("/items")).resolves.toEqual({});
  });
});
