/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { describeFailure } from "../describe-failure";

const requestError = (statusCode: number, error: string) =>
  Object.assign(new Error(`Failed to POST /some/path for clusterId=some-id: ${error}`, { cause: new Response() }), {
    statusCode,
    error,
  });

describe("describeFailure", () => {
  it("gives the status and the message that the API server answered", async () => {
    expect(await describeFailure(requestError(403, JSON.stringify({ message: "nodes is forbidden" })))).toEqual({
      httpStatus: 403,
      message: "nodes is forbidden",
    });
  });

  it.each([
    ["the error of Prometheus", JSON.stringify({ status: "error", error: "parse error" }), "parse error"],
    ["a nested message", JSON.stringify({ error: { message: "no such tenant" } }), "no such tenant"],
    ["plain text", "no org id\n", "no org id"],
  ])("finds %s in the body", async (_name, body, message) => {
    expect(await describeFailure(requestError(400, body))).toEqual({ httpStatus: 400, message });
  });

  it.each(["<html><body>nginx</body></html>", "", "{}", "null"])(
    "gives the name of the status for %j",
    async (body) => {
      expect(await describeFailure(requestError(404, body))).toEqual({ httpStatus: 404, message: "Not Found" });
    },
  );

  it("reads the body of a response that nobody has read", async () => {
    const cause = new Response("no org id", { status: 401, statusText: "Unauthorized" });

    expect(await describeFailure(new Error("Failed", { cause }))).toEqual({ httpStatus: 401, message: "no org id" });
  });

  it("reads the error of the Kubernetes client", async () => {
    const error = Object.assign(new Error("HTTP-Code: 403"), {
      code: 403,
      body: '{"message":"services is forbidden"}',
    });

    expect(await describeFailure(new Error("Failed to list services", { cause: error }))).toEqual({
      httpStatus: 403,
      message: "services is forbidden",
    });
  });

  it("gives the cause closest to the network, as fetch says only that it failed", async () => {
    const cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9090"), { code: "ECONNREFUSED" });

    expect(await describeFailure(new TypeError("fetch failed", { cause }))).toEqual({
      message: "connect ECONNREFUSED 127.0.0.1:9090",
    });
  });

  it("gives the code of a cause without a message", async () => {
    const cause = Object.assign(new Error(""), { code: "ECONNREFUSED" });

    expect(await describeFailure(new TypeError("fetch failed", { cause }))).toEqual({ message: "ECONNREFUSED" });
  });

  it.each([
    "Request timed out after 10000ms",
    Object.assign(new Error("This operation was aborted"), { name: "AbortError" }),
    new Error("Failed", { cause: "The operation timed out" }),
  ])("says that there was no answer in time for %s", async (error) => {
    expect(await describeFailure(error)).toEqual({ message: "No answer in time" });
  });

  it("says that an answer that is not JSON is not from Prometheus", async () => {
    expect(await describeFailure(new SyntaxError("Unexpected token '<'"))).toEqual({
      message: "The answer is not from the API of Prometheus",
    });
  });

  it("leaves out the ID of the cluster", async () => {
    expect(await describeFailure(new Error("Failed to GET /version for clusterId=abc123: closed"))).toEqual({
      message: "Failed to GET /version: closed",
    });
  });

  it("shortens a long answer", async () => {
    const { message } = await describeFailure(requestError(500, "x".repeat(5000)));

    expect(message).toBe(`${"x".repeat(300)}…`);
  });

  it.each([undefined, null, {}])("copes with %j", async (error) => {
    expect(await describeFailure(error)).toEqual({ message: "Unknown error" });
  });

  it("ends for a cause that is its own cause", async () => {
    const error = new Error("round and round");

    error.cause = error;

    expect(await describeFailure(error)).toEqual({ message: "round and round" });
  });
});
