/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import createHandlerForRouteInjectable from "../../../main/router/create-handler-for-route.injectable";
import followNameListInjectable from "./follow-name-list.injectable";
import openObjectNamesRouteInjectable from "./open-object-names-route.injectable";
import setObjectNamesRouteInjectable from "./set-object-names-route.injectable";

import type { NameList } from "../common/object-names";
import type { FollowNameListParams } from "./follow-name-list.injectable";

/** A response of the proxy, as far as the routes use it. */
class FakeResponse extends EventEmitter {
  destroyed = false;
  statusCode = 200;
  readonly setHeader = vi.fn();
  readonly flushHeaders = vi.fn();
  readonly write = vi.fn();
  readonly end = vi.fn();

  close() {
    this.destroyed = true;
    this.emit("close");
  }
}

describe("the routes for the names of objects", () => {
  let followed: Map<string, FollowNameListParams>;
  let open: (clusterId?: string) => Promise<FakeResponse>;
  let set: (lists: unknown, clusterId?: string) => Promise<FakeResponse>;
  const configMaps: NameList = { kind: "ConfigMap", namespace: "shop" };
  const secrets: NameList = { kind: "Secret", namespace: "shop" };

  beforeEach(() => {
    followed = new Map();

    const di = getDiForUnitTesting();

    di.override(followNameListInjectable, () => async (params) => {
      followed.set(`${params.list.kind}/${params.list.namespace}`, params);
    });

    const createHandler = di.inject(createHandlerForRouteInjectable);
    const request =
      (injectable: typeof openObjectNamesRouteInjectable | typeof setObjectNamesRouteInjectable) =>
      async (clusterId: string, payload?: unknown) => {
        const res = new FakeResponse();
        const route = di.inject(injectable as typeof openObjectNamesRouteInjectable);

        await createHandler(route as never)(
          { cluster: { id: clusterId }, params: { id: "one" }, payload, raw: { res } } as never,
          res as never,
        );

        return res;
      };

    open = (clusterId = "a") => request(openObjectNamesRouteInjectable)(clusterId);
    set = (lists, clusterId = "a") => request(setObjectNamesRouteInjectable)(clusterId, lists);
  });

  it("stream what happens in the lists that were asked for, and only while they are", async () => {
    const stream = await open();

    expect(stream.flushHeaders).toHaveBeenCalledOnce();
    expect(stream.end).not.toHaveBeenCalled();

    await set([configMaps, secrets]);
    followed.get("Secret/shop")?.onEvent({ type: "listed", names: ["a"] });
    expect(stream.write).toHaveBeenCalledExactlyOnceWith(
      '{"kind":"Secret","namespace":"shop","type":"listed","names":["a"]}\n',
    );

    const before = followed.get("ConfigMap/shop");

    await set([configMaps]);
    expect(followed.get("Secret/shop")?.signal.aborted).toBe(true);
    expect(followed.get("ConfigMap/shop")).toBe(before);
    expect(before?.signal.aborted).toBe(false);

    followed.get("Secret/shop")?.onEvent({ type: "added", name: "b" });
    expect(stream.write).toHaveBeenCalledOnce();
  });

  it("stop everything when the frame closes the stream", async () => {
    const stream = await open();

    await set([configMaps, secrets]);
    stream.close();

    expect([...followed.values()].every(({ signal }) => signal.aborted)).toBe(true);
    expect((await set([configMaps])).statusCode).toBe(404);
  });

  it("keep the streams of the clusters apart", async () => {
    await open("a");

    expect((await set([configMaps], "b")).statusCode).toBe(404);
    expect(followed.size).toBe(0);
  });

  it("follow nothing but names of namespaces, and of the two kinds", async () => {
    await open();
    await set([
      { kind: "Pod", namespace: "shop" },
      { kind: "Secret", namespace: ".." },
      { kind: "Secret", namespace: "a/b" },
      { kind: "Secret" },
      null,
      secrets,
    ]);

    expect([...followed.keys()]).toEqual(["Secret/shop"]);
    expect((await set({ kind: "Secret" })).statusCode).toBe(400);
  });
});
