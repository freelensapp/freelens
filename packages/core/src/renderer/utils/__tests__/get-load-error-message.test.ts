/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { describe, expect, it } from "vitest";
import { getLoadErrorMessage } from "../get-load-error-message";

const forbidden = {
  kind: "Status",
  apiVersion: "v1",
  status: "Failure",
  message: 'secrets "web-tls" is forbidden',
  reason: "Forbidden",
  code: 403,
};

describe("getLoadErrorMessage", () => {
  it("gives the message of a Kubernetes Status", () => {
    expect(getLoadErrorMessage(forbidden)).toBe('secrets "web-tls" is forbidden');
  });

  it("gives the message of an Error", () => {
    expect(getLoadErrorMessage(new Error("Failed to fetch"))).toBe("Failed to fetch");
  });

  it("gives the messages of an Error and of each of its causes", () => {
    const error = new Error("outer", { cause: new Error("Failed to load /api/v1/secrets", { cause: forbidden }) });

    expect(getLoadErrorMessage(error)).toBe('outer: Failed to load /api/v1/secrets: secrets "web-tls" is forbidden');
  });

  it("gives the messages of a parsed API error", () => {
    const error = new JsonApiErrorParsed({ code: 404 }, ['secrets "web-tls" not found', "try again"]);

    expect(getLoadErrorMessage(error)).toBe('secrets "web-tls" not found\ntry again');
  });

  it("gives a string as it is", () => {
    expect(getLoadErrorMessage("Forbidden by the proxy")).toBe("Forbidden by the proxy");
  });
});
