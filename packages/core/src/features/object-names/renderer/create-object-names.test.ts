/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { noop } from "es-toolkit";
import { autorun } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import apiBaseInjectable from "../../../common/k8s-api/api-base.injectable";
import { getDiForUnitTesting } from "../../../renderer/getDiForUnitTesting";
import createObjectNamesInjectable from "./create-object-names.injectable";

import type { JsonApi } from "@freelensapp/json-api";

import type { NameList, NameListMessage } from "../common/object-names";
import type { ObjectNames } from "./create-object-names.injectable";

const configMaps: NameList = { kind: "ConfigMap", namespace: "shop" };
const secrets: NameList = { kind: "Secret", namespace: "shop" };

describe("the names of objects in a frame", () => {
  let names: ObjectNames;
  let streams: { path: string; signal: AbortSignal; send: (text: string) => Promise<void>; end: () => Promise<void> }[];
  const post = vi.fn(async () => ({}));
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const send = (message: NameListMessage) => streams.at(-1)!.send(`${JSON.stringify(message)}\n`);
  const namesOf = (list: NameList) => {
    const known = names.namesOf(list);

    return known && [...known];
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    streams = [];

    const getResponse = async (path: string, _: unknown, { signal }: { signal: AbortSignal }) => {
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (controller) => void (stream = controller) });

      signal.addEventListener("abort", () => stream.error(new DOMException("aborted", "AbortError")));
      streams.push({
        path,
        signal,
        send: async (text) => {
          stream.enqueue(new TextEncoder().encode(text));
          await settle();
        },
        end: async () => {
          stream.close();
          await settle();
        },
      });

      return { ok: true, status: 200, body };
    };
    const di = getDiForUnitTesting();

    di.override(loggerInjectionToken, () => ({ debug: noop, info: noop, warn: noop, error: noop, silly: noop }));
    di.override(apiBaseInjectable, () => ({ getResponse, post }) as unknown as JsonApi);
    names = di.inject(createObjectNamesInjectable)();
  });

  afterEach(() => {
    names.follow([]);
    vi.useRealTimers();
  });

  it("are not asked for until a map needs them", async () => {
    names.follow([]);
    await settle();

    expect(streams).toEqual([]);
  });

  it("come over one stream, whatever the lists are", async () => {
    names.follow([configMaps]);
    await settle();
    expect(post).toHaveBeenLastCalledWith(streams[0].path, { data: [configMaps] }, expect.anything());

    names.follow([configMaps]);
    names.follow([secrets, configMaps]);
    await settle();

    expect(streams).toHaveLength(1);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith(streams[0].path, { data: [secrets, configMaps] }, expect.anything());
  });

  it("are unknown until their list arrives, and are followed after that", async () => {
    const seen = new Set<unknown>();
    const stop = autorun(() => void seen.add(names.namesOf(configMaps)?.has("b")));

    names.follow([configMaps, secrets]);
    await settle();
    expect(namesOf(configMaps)).toBeUndefined();

    await send({ ...configMaps, type: "listed", names: ["a"] });
    expect(namesOf(configMaps)).toEqual(["a"]);
    expect(namesOf(secrets)).toBeUndefined();

    await send({ ...configMaps, type: "added", name: "b" });
    await send({ ...configMaps, type: "deleted", name: "a" });
    expect(namesOf(configMaps)).toEqual(["b"]);
    expect([...seen]).toEqual([undefined, false, true]);
    stop();
  });

  it("are unknown when they could not be listed, also when they were known before", async () => {
    names.follow([secrets]);
    await settle();
    await send({ ...secrets, type: "listed", names: ["a"] });
    expect(names.isFailed(secrets)).toBe(false);

    await send({ ...secrets, type: "failed" });
    expect(names.isFailed(secrets)).toBe(true);
    expect(namesOf(secrets)).toBeUndefined();

    await send({ ...secrets, type: "added", name: "b" });
    expect(namesOf(secrets)).toBeUndefined();
  });

  it("are forgotten when no map needs them, and what is still on its way is ignored", async () => {
    names.follow([configMaps, secrets]);
    await settle();
    await send({ ...secrets, type: "listed", names: ["a"] });

    names.follow([configMaps]);
    expect(namesOf(secrets)).toBeUndefined();
    await send({ ...secrets, type: "listed", names: ["a"] });
    expect(namesOf(secrets)).toBeUndefined();
  });

  it("close the stream when nothing needs them anymore", async () => {
    names.follow([configMaps]);
    await settle();
    names.follow([]);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(streams).toHaveLength(1);
    expect(streams[0].signal.aborted).toBe(true);
  });

  it("stay known while a stream that broke is opened again", async () => {
    names.follow([configMaps]);
    await settle();
    await send({ ...configMaps, type: "listed", names: ["a"] });
    await streams[0].end();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(streams).toHaveLength(1);
    expect(namesOf(configMaps)).toEqual(["a"]);

    await vi.advanceTimersByTimeAsync(1);
    expect(streams).toHaveLength(2);
    expect(streams[1].path).not.toBe(streams[0].path);
    expect(post).toHaveBeenLastCalledWith(streams[1].path, { data: [configMaps] }, expect.anything());

    await send({ ...configMaps, type: "listed", names: [] });
    expect(namesOf(configMaps)).toEqual([]);
  });

  it("can come in any pieces", async () => {
    names.follow([configMaps]);
    await settle();

    const line = JSON.stringify({ ...configMaps, type: "listed", names: ["a"] });

    await streams[0].send(line.slice(0, 20));
    expect(namesOf(configMaps)).toBeUndefined();
    await streams[0].send(`${line.slice(20)}\n${JSON.stringify({ ...configMaps, type: "added", name: "b" })}\n`);
    expect(namesOf(configMaps)).toEqual(["a", "b"]);
  });
});
