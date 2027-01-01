/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { Semaphore } from "es-toolkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import lensFetchInjectable from "../../../main/fetch/lens-fetch.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import followNameListInjectable from "./follow-name-list.injectable";

import type { NameListEvent } from "../common/object-names";

const accept = "application/json;as=Table;g=meta.k8s.io;v=v1";
const contents = "dG9wIHNlY3JldA==";
const table = (names: string[], resourceVersion = "10") => ({
  kind: "Table",
  apiVersion: "meta.k8s.io/v1",
  metadata: { resourceVersion },
  columnDefinitions: [
    { name: "Type", format: "" },
    { name: "Name", format: "name" },
  ],
  rows: names.map((name) => ({ cells: ["Opaque", name, 1], object: null })),
});
/** An event has the columns only when it is the first one of its watch. */
const event = (type: string, name: string) => ({ type, object: { ...table([name]), columnDefinitions: null } });
const secret = (name: string) => ({
  kind: "Secret",
  apiVersion: "v1",
  metadata: { name },
  data: { password: contents },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("following the names of the Secrets of a namespace", () => {
  let events: NameListEvent[];
  let controller: AbortController;
  let lists: (() => Response | Promise<Response>)[];
  let watches: {
    url: URL;
    signal?: AbortSignal | null;
    send: (line: unknown) => Promise<void>;
    end: () => Promise<void>;
  }[];
  let headers: unknown[];
  let logged: unknown[][];
  let requests: Semaphore;
  let start: () => Promise<void>;
  const settle = async () => void (await vi.advanceTimersByTimeAsync(0));

  beforeEach(() => {
    vi.useFakeTimers();
    events = [];
    controller = new AbortController();
    lists = [];
    watches = [];
    headers = [];
    logged = [];
    requests = new Semaphore(1);

    const di = getDiForUnitTesting();
    const log = (...message: unknown[]) => void logged.push(message);

    di.override(loggerInjectionToken, () => ({ debug: log, info: log, warn: log, error: log, silly: log }));
    di.override(
      lensFetchInjectable,
      () =>
        (async (path: string, init: RequestInit) => {
          const url = new URL(path, "https://localhost");

          headers.push(init.headers);

          if (!url.searchParams.has("watch")) {
            const answer = lists.shift();

            if (!answer) throw new Error("no more lists");

            return answer();
          }

          let stream!: ReadableStreamDefaultController<Uint8Array>;
          const body = new ReadableStream<Uint8Array>({ start: (controller) => void (stream = controller) });

          init.signal?.addEventListener("abort", () => stream.error(new DOMException("aborted", "AbortError")));
          watches.push({
            url,
            signal: init.signal,
            send: async (line) => {
              stream.enqueue(new TextEncoder().encode(`${typeof line === "string" ? line : JSON.stringify(line)}\n`));
              await settle();
            },
            end: async () => {
              stream.close();
              await settle();
            },
          });

          return new Response(body);
        }) as never,
    );

    const followNameList = di.inject(followNameListInjectable);

    start = () => {
      void followNameList({
        cluster: { id: "some-cluster" },
        list: { kind: "Secret", namespace: "shop" },
        requests,
        signal: controller.signal,
        onEvent: (event) => events.push(event),
      });

      return settle();
    };
  });

  afterEach(() => {
    controller.abort();
    // Whatever the cluster answers, neither a frame nor the log gets it.
    expect(JSON.stringify([events, logged.map((message) => message.map(String))])).not.toContain(contents);
    vi.useRealTimers();
  });

  it("asks for a table alone, and tells the names and who comes and goes", async () => {
    lists.push(() => json(table(["a", "b"])));
    await start();

    expect(events).toEqual([{ type: "listed", names: ["a", "b"] }]);
    expect(watches).toHaveLength(1);
    expect(watches[0].url.pathname).toBe("/some-cluster/api/v1/namespaces/shop/secrets");
    expect(Object.fromEntries(watches[0].url.searchParams)).toEqual({
      includeObject: "None",
      watch: "1",
      allowWatchBookmarks: "true",
      resourceVersion: "10",
    });
    expect(headers).toEqual([{ Accept: accept }, { Accept: accept }]);

    events.length = 0;
    await watches[0].send({ type: "ADDED", object: table(["c"]) });
    await watches[0].send(event("MODIFIED", "c"));
    await watches[0].send(event("BOOKMARK", ""));
    await watches[0].send(event("DELETED", "a"));

    expect(events).toEqual([
      { type: "added", name: "c" },
      { type: "deleted", name: "a" },
    ]);
  });

  it.each([
    ["the full list", () => json({ kind: "SecretList", items: [secret("a")] })],
    ["a table without a column for the name", () => json({ ...table(["a"]), columnDefinitions: [{ format: "" }] })],
    ["something else than JSON", () => new Response(`<html>${contents}</html>`)],
    ["a refusal", () => json({ kind: "Status", message: `forbidden ${contents}` }, 403)],
    ["that it has no tables", () => json({ kind: "Status", message: contents }, 406)],
  ])("fails for good when the server answers with %s", async (_, answer) => {
    lists.push(answer);
    await start();

    expect(events).toEqual([{ type: "failed" }]);

    lists.push(() => json(table(["a"])));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(events).toHaveLength(1);
    expect(watches).toEqual([]);
  });

  it("tries again, less and less often, when the cluster does not answer", async () => {
    const list = vi.fn(() => json(contents, 503));

    lists = Array.from({ length: 20 }, () => list);
    await start();
    expect(events).toEqual([{ type: "failed" }]);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(list).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(list).toHaveBeenCalledTimes(3);

    lists = [() => json(table(["a"]))];
    await vi.advanceTimersByTimeAsync(8_000);
    expect(events.at(-1)).toEqual({ type: "listed", names: ["a"] });
  });

  it("lists again when the watch ends, and says nothing in between", async () => {
    lists.push(
      () => json(table(["a"])),
      () => json(table(["b"], "20")),
    );
    await start();
    await vi.advanceTimersByTimeAsync(1_800_000);
    await watches[0].end();
    expect(events).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(events).toEqual([
      { type: "listed", names: ["a"] },
      { type: "listed", names: ["b"] },
    ]);
    expect(watches[1].url.searchParams.get("resourceVersion")).toBe("20");
  });

  it.each([
    ["full objects", { type: "ADDED", object: secret("c") }],
    ["an error", { type: "ERROR", object: { kind: "Status", code: 410, message: contents } }],
    ["something else than JSON", contents],
  ])("drops a watch that sends %s, and lists again", async (_, line) => {
    lists.push(
      () => json(table(["a"])),
      () => json(table(["a", "c"])),
    );
    await start();
    await watches[0].send(line);
    expect(events).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(events.at(-1)).toEqual({ type: "listed", names: ["a", "c"] });
  });

  it("ends the watch, and asks for nothing more, once it is stopped", async () => {
    lists.push(() => json(table(["a"])));
    await start();
    expect(watches[0].signal?.aborted).toBe(false);

    controller.abort();
    expect(watches[0].signal?.aborted).toBe(true);

    const list = vi.fn(() => json(table([])));

    lists.push(list);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(list).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);
  });

  it("counts as a request while it lists, and not while it watches", async () => {
    let answer = (_: Response) => {};

    lists.push(() => new Promise<Response>((resolve) => (answer = resolve)));
    await start();
    expect(requests.available).toBe(0);

    answer(json(table(["a"])));
    await settle();
    expect(watches).toHaveLength(1);
    expect(requests.available).toBe(1);
  });
});
