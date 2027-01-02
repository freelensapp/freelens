/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { STATUS_CODES } from "node:http";
import { isRequestError } from "@freelensapp/utilities";
import { isObject } from "es-toolkit/compat";

import type { MetricsFailure } from "../common/channel";

const maxMessageLength = 300;
const maxCauses = 6;

const causesOf = (error: unknown): unknown[] => {
  const chain = [error];

  while (chain.length < maxCauses) {
    const { cause } = (chain.at(-1) ?? {}) as { cause?: unknown };

    if (cause === undefined || cause === null) {
      break;
    }

    chain.push(cause);
  }

  return chain;
};

/**
 * The reason in the body of an answer: the `message` of a Kubernetes status, the `error` of the Prometheus API, or the
 * text as it is. There is none in a page of a proxy or of a login.
 */
const reasonIn = (body: string): string | undefined => {
  const text = body.trim();

  try {
    const parsed = JSON.parse(text) as { message?: unknown; error?: unknown } | null;
    const nested = (parsed?.error as { message?: unknown } | undefined)?.message;
    const reason = [parsed?.message, parsed?.error, nested].find((value) => typeof value === "string" && value);

    return reason as string | undefined;
  } catch {
    return text && !text.startsWith("<") ? text : undefined;
  }
};

const shorten = (message: string) =>
  message.length > maxMessageLength ? `${message.slice(0, maxMessageLength)}…` : message;

const answer = (httpStatus: number, body: string, statusText?: string): MetricsFailure => ({
  httpStatus,
  message: shorten(reasonIn(body) || statusText || STATUS_CODES[httpStatus] || "No reason given"),
});

const isTimeout = (error: unknown) =>
  // `withTimeout` aborts with a text, which some of the requests reject with as it is.
  (typeof error === "string" && error.includes("timed out")) ||
  ["AbortError", "TimeoutError"].includes((error as { name?: string } | undefined)?.name ?? "");

/**
 * Says in a few words why a request failed, for the user: what the server answered, or else the cause closest to the
 * network, as `fetch` itself says only that it failed.
 */
export const describeFailure = async (error: unknown): Promise<MetricsFailure> => {
  const causes = causesOf(error);

  for (const cause of causes) {
    if (isTimeout(cause)) {
      return { message: "No answer in time" };
    }

    if (isRequestError(cause) && typeof cause.statusCode === "number") {
      return answer(cause.statusCode, cause.error ?? "");
    }

    if (!isObject(cause)) {
      continue;
    }

    const { status, statusText, text, code, body } = cause as Record<string, unknown>;

    // A response, whose body nobody has read yet.
    if (typeof status === "number" && typeof text === "function") {
      const content = await (cause as Response).text().catch(() => "");

      return answer(status, content, statusText as string);
    }

    // The error of the Kubernetes client.
    if (typeof code === "number" && code >= 100 && code < 600) {
      return answer(code, typeof body === "string" ? body : JSON.stringify(body ?? ""));
    }

    if (cause instanceof SyntaxError) {
      return { message: "The answer is not from the API of Prometheus" };
    }
  }

  const messages = causes.map((cause) => {
    const { message, code } = (cause ?? {}) as { message?: string; code?: string };

    return typeof cause === "string" ? cause : message || code;
  });
  const message = messages.findLast(Boolean) ?? "Unknown error";

  return { message: shorten(String(message).replace(/ for clusterId=[^\s:]+/g, "")) };
};
