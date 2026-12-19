/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../../getDiForUnitTesting";
import apiKubeInjectable from "../../../../k8s/api-kube.injectable";
import storesAndApisCanBeCreatedInjectable from "../../../../stores-apis-can-be-created.injectable";
import followLogsInjectable from "../follow-logs.injectable";

import type { KubeJsonApi } from "@freelensapp/kube-api";

import type { FollowLogs } from "../follow-logs.injectable";

describe("follow logs", () => {
  const pod = { name: "pod-a", namespace: "default" };
  const encoder = new TextEncoder();
  let getResponse: ReturnType<typeof vi.fn>;
  let followLogs: FollowLogs;
  let onLines: ReturnType<typeof vi.fn<(lines: string) => void>>;
  let body: ReadableStreamDefaultController<Uint8Array>;
  let onCancel: ReturnType<typeof vi.fn<() => void>>;
  let controller: AbortController;

  const respondWith = (status: number) => {
    onCancel = vi.fn<() => void>();

    const stream = new ReadableStream<Uint8Array>({
      start: (streamController) => {
        body = streamController;
      },
      cancel: onCancel,
    });

    getResponse.mockImplementation(async (_path, _params, { signal }: { signal: AbortSignal }) => {
      // As fetch does, an abort fails the read that waits for the next chunk.
      signal.addEventListener("abort", () => body.error(signal.reason));

      return { ok: status === 200, status, body: stream };
    });
  };
  const receivedLines = () => onLines.mock.calls.map(([lines]) => lines);
  const follow = () => followLogs(pod, { container: "app", timestamps: true }, onLines, controller.signal);

  beforeEach(() => {
    const di = getDiForUnitTesting();

    getResponse = vi.fn();
    onLines = vi.fn<(lines: string) => void>();
    controller = new AbortController();
    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(apiKubeInjectable, () => ({ getResponse }) as unknown as KubeJsonApi);

    respondWith(200);
    followLogs = di.inject(followLogsInjectable);
  });

  it("asks for the log of the pod and goes on reading it", async () => {
    const following = follow();

    body.close();
    await following;

    expect(getResponse).toHaveBeenCalledWith(
      "/api/v1/namespaces/default/pods/pod-a/log",
      { query: { container: "app", timestamps: true, follow: true } },
      { signal: controller.signal },
    );
  });

  it("passes on several lines of one chunk together", async () => {
    const following = follow();

    body.enqueue(encoder.encode("one\r\ntwo\rthree\n"));
    body.close();
    await following;

    expect(receivedLines()).toEqual(["one\r\ntwo\rthree\n"]);
  });

  it("puts a line that is split between two chunks together", async () => {
    const following = follow();

    body.enqueue(encoder.encode("one\ntw"));
    body.enqueue(encoder.encode("o\n"));
    body.close();
    await following;

    expect(receivedLines()).toEqual(["one\n", "two\n"]);
  });

  it("puts a character that is split between two chunks together", async () => {
    const bytes = encoder.encode("né 🚀\n");
    const following = follow();

    // In the middle of the four bytes of the rocket.
    body.enqueue(bytes.slice(0, -3));
    body.enqueue(bytes.slice(-3));
    body.close();
    await following;

    expect(receivedLines()).toEqual(["né 🚀\n"]);
  });

  it("leaves out a line that the end of the stream cuts off", async () => {
    const following = follow();

    body.enqueue(encoder.encode("one\ntw"));
    body.close();
    await following;

    expect(receivedLines()).toEqual(["one\n"]);
  });

  it("stops when it is aborted", async () => {
    const following = follow();

    body.enqueue(encoder.encode("one\n"));
    await vi.waitFor(() => expect(receivedLines()).toEqual(["one\n"]));
    controller.abort();

    await expect(following).rejects.toThrow();
    expect(receivedLines()).toEqual(["one\n"]);
  });

  it("fails on an error status, without reading the error as lines", async () => {
    respondWith(400);

    await expect(follow()).rejects.toThrow("400");
    expect(onLines).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
  });
});
