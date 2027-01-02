/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { JsonApiErrorParsed } from "@freelensapp/json-api";
import { KubeObject } from "@freelensapp/kube-object";
import { noop, WrappedAbortController } from "@freelensapp/utilities";
import { observe, reaction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KubeObjectStore } from "../kube-object.store";

import type { FetchRequestInit as RequestInit } from "@freelensapp/json-api";
import type { KubeApi, KubeApiWatchCallback, KubeApiWatchOptions } from "@freelensapp/kube-api";
import type { KubeJsonApiDataFor } from "@freelensapp/kube-object";

import type { KubeObjectStoreLoadingParams, KubeObjectStoreOptions } from "../kube-object.store";
import type { WatchReconnect } from "../watch-reconnect";

class FakeKubeObjectStore extends KubeObjectStore<KubeObject> {
  constructor(
    private readonly _loadItems: (params: KubeObjectStoreLoadingParams) => KubeObject[],
    api: Partial<KubeApi<KubeObject>>,
    opts?: KubeObjectStoreOptions,
    watchReconnect?: WatchReconnect,
  ) {
    super(
      {
        context: {
          allNamespaces: [],
          contextNamespaces: [],
          hasSelectedAll: false,
          isGlobalWatchEnabled: () => true,
          isLoadingAll: () => true,
        },
        logger: {
          debug: noop,
          error: noop,
          info: noop,
          silly: noop,
          warn: noop,
        },
        watchReconnect,
      },
      api as KubeApi<KubeObject>,
      opts,
    );
  }

  async loadItems(params: KubeObjectStoreLoadingParams) {
    return Promise.resolve(this._loadItems(params));
  }
}

// Unlike FakeKubeObjectStore above, this exercises the real `loadItems()` --
// the method that owns the `onLoadFailure` branches -- against a fake
// `api.list()`, instead of bypassing it entirely.
class RealLoadItemsKubeObjectStore extends KubeObjectStore<KubeObject> {
  constructor(api: Partial<KubeApi<KubeObject>>, isLoadingAll: (namespaces: string[]) => boolean = () => true) {
    super(
      {
        context: {
          allNamespaces: [],
          contextNamespaces: [],
          hasSelectedAll: false,
          isGlobalWatchEnabled: () => true,
          isLoadingAll,
        },
        logger: {
          debug: noop,
          error: noop,
          info: noop,
          silly: noop,
          warn: noop,
        },
      },
      api as KubeApi<KubeObject>,
    );
  }
}

describe("KubeObjectStore", () => {
  it("should remove an object from the list of items after it is not returned from listing the same namespace again", async () => {
    const loadItems = vi.fn();
    const obj = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        namespace: "default",
        selfLink: "/some/self/link",
      },
    });
    const store = new FakeKubeObjectStore(loadItems, {
      isNamespaced: true,
    });

    loadItems.mockImplementationOnce(() => [obj]);

    await store.loadAll({
      namespaces: ["default"],
    });

    expect(store.items).toContain(obj);

    loadItems.mockImplementationOnce(() => []);

    await store.loadAll({
      namespaces: ["default"],
    });

    expect(store.items).not.toContain(obj);
  });

  it("should not remove an object that is not returned, if it is in a different namespace", async () => {
    const loadItems = vi.fn();
    const objInDefaultNamespace = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        namespace: "default",
        selfLink: "/some/self/link",
      },
    });
    const objNotInDefaultNamespace = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        namespace: "not-default",
        selfLink: "/some/self/link",
      },
    });
    const store = new FakeKubeObjectStore(loadItems, {
      isNamespaced: true,
    });

    loadItems.mockImplementationOnce(() => [objInDefaultNamespace]);

    await store.loadAll({
      namespaces: ["default"],
    });

    expect(store.items).toContain(objInDefaultNamespace);

    loadItems.mockImplementationOnce(() => [objNotInDefaultNamespace]);

    await store.loadAll({
      namespaces: ["not-default"],
    });

    expect(store.items).toContain(objInDefaultNamespace);
  });

  it("should remove all objects not returned if the api is cluster-scoped", async () => {
    const loadItems = vi.fn();
    const clusterScopedObject1 = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        selfLink: "/some/self/link",
      },
    });
    const clusterScopedObject2 = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        namespace: "not-default",
        selfLink: "/some/self/link",
      },
    });
    const store = new FakeKubeObjectStore(loadItems, {
      isNamespaced: false,
    });

    loadItems.mockImplementationOnce(() => [clusterScopedObject1]);

    await store.loadAll({});

    expect(store.items).toContain(clusterScopedObject1);

    loadItems.mockImplementationOnce(() => [clusterScopedObject2]);

    await store.loadAll({});

    expect(store.items).not.toContain(clusterScopedObject1);
  });

  it("should not treat an aborted load as a failed load", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);
    const loadItems = vi.fn();
    const obj = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        selfLink: "/some/self/link",
      },
    });
    const store = new FakeKubeObjectStore(loadItems, {
      isNamespaced: false,
    });

    loadItems.mockImplementationOnce(() => [obj]);

    await store.loadAll({});

    expect(store.items).toContain(obj);

    loadItems.mockImplementationOnce(() => {
      throw new DOMException("The operation was aborted.", "AbortError");
    });

    const result = await store.loadAll({});

    expect(result).toBeUndefined();
    // the freshly loaded items and the loading flags must be left untouched
    expect(store.items).toContain(obj);
    expect(store.failedLoading).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it("should not treat a load with an already-aborted signal as a failed load", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);
    const loadItems = vi.fn();
    const obj = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        selfLink: "/some/self/link",
      },
    });
    const store = new FakeKubeObjectStore(loadItems, {
      isNamespaced: false,
    });

    loadItems.mockImplementationOnce(() => [obj]);

    await store.loadAll({});

    expect(store.items).toContain(obj);

    const controller = new AbortController();

    controller.abort();

    loadItems.mockImplementationOnce(() => {
      throw new Error("boom");
    });

    const result = await store.loadAll({
      reqInit: { signal: controller.signal } as RequestInit,
    });

    expect(result).toBeUndefined();
    expect(store.items).toContain(obj);
    expect(store.failedLoading).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it("should treat a genuine load failure as a failed load", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);
    const loadItems = vi.fn();
    const obj = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        selfLink: "/some/self/link",
      },
    });
    const store = new FakeKubeObjectStore(loadItems, {
      isNamespaced: false,
    });

    loadItems.mockImplementationOnce(() => [obj]);

    await store.loadAll({});

    expect(store.items).toContain(obj);

    loadItems.mockImplementationOnce(() => {
      throw new Error("boom");
    });

    const result = await store.loadAll({});

    expect(result).toBeUndefined();
    // a real failure still resets the store and flags the failure
    expect(store.items).not.toContain(obj);
    expect(store.failedLoading).toBe(true);
    expect(warnSpy).toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it("does not report an aborted cluster-scoped/all-namespaces load through onLoadFailure", async () => {
    const onLoadFailure = vi.fn();
    const obj = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        selfLink: "/some/self/link",
      },
    });
    const list = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("signal is aborted without reason", "AbortError"))
      .mockResolvedValueOnce([obj]);
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: false, list });

    const result = await store.loadAll({ onLoadFailure });

    expect(result).toBeUndefined();
    expect(onLoadFailure).not.toHaveBeenCalled();
    expect(store.failedLoading).toBe(false);
    // the store must not believe it is loaded: the next load (e.g. the view
    // mounting again) has to populate it
    expect(store.isLoaded).toBe(false);

    await store.loadAll({ onLoadFailure });

    expect(store.items).toContain(obj);
    expect(store.isLoaded).toBe(true);
    expect(onLoadFailure).not.toHaveBeenCalled();
  });

  it("keeps the loaded items and the loaded state when a cluster-scoped/all-namespaces reload is aborted", async () => {
    const onLoadFailure = vi.fn();
    const first = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "first",
        resourceVersion: "1",
        uid: "uid-first",
        selfLink: "/some/self/link/first",
      },
    });
    const second = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "second",
        resourceVersion: "2",
        uid: "uid-second",
        selfLink: "/some/self/link/second",
      },
    });
    const list = vi
      .fn()
      .mockResolvedValueOnce([first])
      .mockRejectedValueOnce(new DOMException("signal is aborted without reason", "AbortError"))
      .mockResolvedValueOnce([second]);
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: false, list });

    await store.loadAll({ onLoadFailure });

    expect(store.items).toContain(first);
    expect(store.isLoaded).toBe(true);

    const result = await store.loadAll({ onLoadFailure });

    expect(result).toBeUndefined();
    expect(onLoadFailure).not.toHaveBeenCalled();
    // the aborted reload leaves everything as it was
    expect(store.items).toContain(first);
    expect(store.items).toHaveLength(1);
    expect(store.isLoaded).toBe(true);
    expect(store.failedLoading).toBe(false);

    await store.loadAll({ onLoadFailure });

    expect(store.items).toContain(second);
    expect(store.items).toHaveLength(1);
    expect(onLoadFailure).not.toHaveBeenCalled();
  });

  it("treats a cluster-scoped/all-namespaces failure on an already-aborted signal as an abort", async () => {
    const onLoadFailure = vi.fn();
    const obj = new KubeObject({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name: "some-obj-name",
        resourceVersion: "1",
        uid: "some-uid",
        selfLink: "/some/self/link",
      },
    });
    const list = vi.fn().mockResolvedValueOnce([obj]).mockRejectedValueOnce(new Error("boom"));
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: false, list });

    await store.loadAll({ onLoadFailure });

    const controller = new AbortController();

    controller.abort();

    const result = await store.loadAll({ reqInit: { signal: controller.signal } as RequestInit, onLoadFailure });

    expect(result).toBeUndefined();
    expect(onLoadFailure).not.toHaveBeenCalled();
    expect(store.items).toContain(obj);
    expect(store.isLoaded).toBe(true);
    expect(store.failedLoading).toBe(false);
  });

  it("still reports a genuine cluster-scoped/all-namespaces load failure through onLoadFailure", async () => {
    const onLoadFailure = vi.fn();
    const list = vi.fn().mockRejectedValueOnce(new Error("boom"));
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: false, list });

    await store.loadAll({ onLoadFailure });

    expect(onLoadFailure).toHaveBeenCalledTimes(1);
    expect(onLoadFailure.mock.calls[0][0].message).toContain("Failed to load");
  });

  it("does not report an aborted namespaced load through onLoadFailure", async () => {
    const onLoadFailure = vi.fn();
    const list = vi.fn().mockRejectedValueOnce(new DOMException("The operation was aborted.", "AbortError"));
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);

    const result = await store.loadAll({ namespaces: ["some-namespace"], onLoadFailure });

    expect(result).toBeUndefined();
    expect(onLoadFailure).not.toHaveBeenCalled();
    expect(store.failedLoading).toBe(false);
  });

  it("treats a namespaced failure on an already-aborted signal as an abort", async () => {
    const onLoadFailure = vi.fn();
    const list = vi.fn().mockRejectedValueOnce(new Error("boom"));
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);
    const controller = new AbortController();

    controller.abort();

    const result = await store.loadAll({
      namespaces: ["some-namespace"],
      reqInit: { signal: controller.signal } as RequestInit,
      onLoadFailure,
    });

    expect(result).toBeUndefined();
    expect(onLoadFailure).not.toHaveBeenCalled();
    expect(store.failedLoading).toBe(false);
  });

  it("still reports a genuine namespaced load failure through onLoadFailure", async () => {
    const onLoadFailure = vi.fn();
    const list = vi.fn().mockRejectedValueOnce(new Error("boom"));
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);

    await store.loadAll({ namespaces: ["some-namespace"], onLoadFailure });

    expect(onLoadFailure).toHaveBeenCalledTimes(1);
    expect(onLoadFailure.mock.calls[0][0].message).toContain("Failed to load");
  });

  it("loads a namespace with more objects than a call takes as arguments", async () => {
    // Spreading a list into push() throws a RangeError from about 125,000 items in Node, and from
    // a few hundred thousand under Vitest, whose stack is larger. One shared object keeps the list
    // cheap to build.
    const count = 1_000_000;
    const shared = new KubeObject({
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "pod", namespace: "big", uid: "uid", resourceVersion: "1", selfLink: "/pod" },
    });
    const big = new Array<KubeObject>(count).fill(shared);
    const small = new KubeObject({
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "small", namespace: "small", uid: "small", resourceVersion: "1", selfLink: "/small" },
    });
    const list = vi.fn(async ({ namespace }: { namespace?: string }) => (namespace === "big" ? big : [small]));
    const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);

    await store.loadAll({ namespaces: ["big", "small"] });

    expect(store.items).toHaveLength(count + 1);
    expect(store.isLoaded).toBe(true);
  });

  describe("when a namespaced list fails", () => {
    const object = (name: string, namespace: string, resourceVersion = "1") =>
      new KubeObject({
        apiVersion: "v1",
        kind: "Foo",
        metadata: {
          name,
          namespace,
          uid: `${namespace}-${name}`,
          resourceVersion,
          selfLink: `/foo/${name}`,
        },
      });
    const status = (code: number, reason: string, message: string) => ({
      kind: "Status",
      apiVersion: "v1",
      status: "Failure",
      code,
      reason,
      message,
    });
    const transientErrors: [string, unknown][] = [
      ["a 500 Status", status(500, "InternalError", "an error on the server")],
      ["a 502 response", new JsonApiErrorParsed({ message: "Bad Gateway" }, ["Bad Gateway"], 502)],
      [
        "a request without an answer",
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
        }),
      ],
    ];

    it.each(transientErrors)("keeps the objects of the namespace and reports %s", async (_description, error) => {
      const onLoadFailure = vi.fn();
      let failA = false;
      const list = vi.fn(async ({ namespace }: { namespace?: string }) => {
        if (namespace === "a" && failA) {
          throw error;
        }

        return [object(`in-${namespace}`, namespace as string)];
      });
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, apiBase: "/api/v1/foos", list },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure });
      expect(store.items.map((item) => item.getName())).toEqual(["in-a", "in-b"]);

      failA = true;
      await store.loadAll({ namespaces: ["a"], onLoadFailure });

      expect(store.items.map((item) => item.getName())).toEqual(["in-a", "in-b"]);
      expect(store.isLoaded).toBe(true);
      expect(store.failedLoading).toBe(false);
      expect(store.loadErrors).toHaveLength(1);
      expect(store.loadErrors[0].cause).toBe(error);
      expect(onLoadFailure).toHaveBeenCalledExactlyOnceWith(store.loadErrors[0]);
    });

    it("keeps the objects of the failed namespace while replacing those of the listed ones", async () => {
      let failA = false;
      let version = "1";
      const list = vi.fn(async ({ namespace }: { namespace?: string }) => {
        if (namespace === "a" && failA) {
          throw status(500, "InternalError", "an error on the server");
        }

        return [object(`in-${namespace}`, namespace as string, version)];
      });
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, apiBase: "/api/v1/foos", list },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });
      failA = true;
      version = "2";

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });

      expect(store.items.map((item) => [item.getName(), item.getResourceVersion()])).toEqual([
        ["in-a", "1"],
        ["in-b", "2"],
      ]);
    });

    it("keeps the objects of a second namespace whose list fails while replacing those of the first", async () => {
      let failB = false;
      let version = "1";
      const list = vi.fn(async ({ namespace }: { namespace?: string }) => {
        if (namespace === "b" && failB) {
          throw status(500, "InternalError", "an error on the server");
        }

        return [object(`in-${namespace}`, namespace as string, version)];
      });
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, apiBase: "/api/v1/foos", list },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });
      failB = true;
      version = "2";

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });

      expect(store.items.map((item) => [item.getName(), item.getResourceVersion()])).toEqual([
        ["in-a", "2"],
        ["in-b", "1"],
      ]);
    });

    it("drops the objects of a namespace whose list is forbidden", async () => {
      const onLoadFailure = vi.fn();
      let failA = false;
      const list = vi.fn(async ({ namespace }: { namespace?: string }) => {
        if (namespace === "a" && failA) {
          throw status(403, "Forbidden", "foos is forbidden");
        }

        return [object(`in-${namespace}`, namespace as string)];
      });
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, apiBase: "/api/v1/foos", list },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure });
      failA = true;

      await store.loadAll({ namespaces: ["a"], onLoadFailure });

      expect(store.items.map((item) => item.getName())).toEqual(["in-b"]);
      expect(store.isLoaded).toBe(true);
      expect(store.failedLoading).toBe(false);
      expect(store.loadErrors).toHaveLength(1);
      expect(onLoadFailure).toHaveBeenCalledExactlyOnceWith(store.loadErrors[0]);
    });
  });

  describe("loadErrors", () => {
    // What a list rejects with when the API server answers with a Status
    const denied = (namespace: string) => ({
      kind: "Status",
      apiVersion: "v1",
      status: "Failure",
      code: 403,
      reason: "Forbidden",
      message: `pods is forbidden: User "someone" cannot list resource "pods" in the namespace "${namespace}"`,
    });
    const object = (name: string, namespace?: string) =>
      new KubeObject({
        apiVersion: "v1",
        kind: "Foo",
        metadata: { name, namespace, uid: name, resourceVersion: "1", selfLink: `/foo/${name}` },
      });
    const listDenying =
      (...deniedNamespaces: string[]) =>
      async ({ namespace }: { namespace?: string }) => {
        if (namespace !== undefined && deniedNamespaces.includes(namespace)) {
          throw denied(namespace);
        }

        return [object(`in-${namespace}`, namespace)];
      };

    it("is empty before the first load", () => {
      const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list: vi.fn() }, () => false);

      expect(store.loadErrors).toEqual([]);
    });

    it("holds the error of one denied namespace of several, with the rejection as its cause, and the store is loaded", async () => {
      const onLoadFailure = vi.fn();
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, apiBase: "/api/v1/pods", list: vi.fn(listDenying("b")) },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b", "c"], onLoadFailure });

      expect(store.loadErrors).toHaveLength(1);
      expect(store.loadErrors[0]).toBeInstanceOf(Error);
      expect(store.loadErrors[0].message).toBe("Failed to load /api/v1/pods");
      expect(store.loadErrors[0].cause).toEqual(denied("b"));
      expect((store.loadErrors[0].cause as { code: number }).code).toBe(403);
      // the same error the callback got
      expect(onLoadFailure).toHaveBeenCalledExactlyOnceWith(store.loadErrors[0]);
      // a partial failure is not a failed store
      expect(store.items.map((item) => item.getName())).toEqual(["in-a", "in-c"]);
      expect(store.isLoaded).toBe(true);
      expect(store.failedLoading).toBe(false);
    });

    it("holds one error for each denied namespace", async () => {
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, list: vi.fn(listDenying("a", "c")) },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b", "c"], onLoadFailure: noop });

      expect(store.loadErrors.map((error) => error.cause)).toEqual([denied("a"), denied("c")]);
    });

    it("holds the error of a denied cluster-scoped list", async () => {
      const onLoadFailure = vi.fn();
      const forbidden = { ...denied(""), message: 'nodes is forbidden: User "someone" cannot list resource "nodes"' };
      const store = new RealLoadItemsKubeObjectStore({
        isNamespaced: false,
        apiBase: "/api/v1/nodes",
        list: vi.fn().mockRejectedValue(forbidden),
      });

      await store.loadAll({ onLoadFailure });

      expect(store.loadErrors).toHaveLength(1);
      expect(store.loadErrors[0].message).toBe("Failed to load /api/v1/nodes");
      expect(store.loadErrors[0].cause).toBe(forbidden);
      expect(onLoadFailure).toHaveBeenCalledExactlyOnceWith(store.loadErrors[0]);
      expect(store.isLoaded).toBe(true);
      expect(store.failedLoading).toBe(false);
    });

    it("holds the error a load without onLoadFailure failed with, which still fails the store", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(noop);
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, apiBase: "/api/v1/pods", list: vi.fn(listDenying("b")) },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b"] });

      expect(store.loadErrors).toHaveLength(1);
      expect(store.loadErrors[0].message).toBe("Failed to load /api/v1/pods");
      expect(store.loadErrors[0].cause).toEqual(denied("b"));
      expect(store.failedLoading).toBe(true);

      warnSpy.mockRestore();
    });

    it("adds nothing for an aborted load", async () => {
      const onLoadFailure = vi.fn();
      const controller = new AbortController();
      const list = vi.fn(async () => {
        controller.abort();
        throw denied("a");
      });
      const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);

      await store.loadAll({
        namespaces: ["a"],
        reqInit: { signal: controller.signal } as RequestInit,
        onLoadFailure,
      });

      expect(store.loadErrors).toEqual([]);
      expect(onLoadFailure).not.toHaveBeenCalled();
    });

    it("adds nothing for an aborted cluster-scoped load", async () => {
      const list = vi.fn().mockRejectedValue(new DOMException("signal is aborted without reason", "AbortError"));
      const store = new RealLoadItemsKubeObjectStore({ isNamespaced: false, list });

      await store.loadAll({ onLoadFailure: noop });

      expect(store.loadErrors).toEqual([]);
    });

    it("adds nothing for a load that a newer load has replaced, but still reports to its caller", async () => {
      let rejectFirst: (reason: unknown) => void = noop;
      const list = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              rejectFirst = reject;
            }),
        )
        .mockResolvedValueOnce([object("second")]);
      const store = new RealLoadItemsKubeObjectStore({ isNamespaced: false, list });
      const firstOnLoadFailure = vi.fn();

      const first = store.loadAll({ onLoadFailure: firstOnLoadFailure });

      await store.loadAll({ onLoadFailure: noop });
      rejectFirst(denied(""));
      await first;

      expect(firstOnLoadFailure).toHaveBeenCalledTimes(1);
      expect(store.loadErrors).toEqual([]);
    });

    it("is cleared by a reload that succeeds", async () => {
      const list = vi.fn(listDenying("b"));
      const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });

      expect(store.loadErrors).toHaveLength(1);

      list.mockImplementation(listDenying());
      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });

      expect(store.loadErrors).toEqual([]);
    });

    it("is replaced as soon as a load starts, by the errors of that load", async () => {
      const list = vi.fn(listDenying("b", "c"));
      const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);
      const seen: (readonly Error[])[] = [];
      const dispose = reaction(
        () => store.loadErrors,
        (loadErrors) => seen.push(loadErrors),
      );

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });
      await store.loadAll({ namespaces: ["a", "c"], onLoadFailure: noop });

      dispose();

      // observable: empty when the second load starts, then its own error
      expect(seen.map((loadErrors) => loadErrors.map((error) => error.cause))).toEqual([
        [denied("b")],
        [],
        [denied("c")],
      ]);
    });

    it("follows a change of namespaces, as the selection reloads the store", async () => {
      const list = vi.fn(listDenying("b"));
      const store = new RealLoadItemsKubeObjectStore({ isNamespaced: true, list }, () => false);

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });

      expect(store.loadErrors).toHaveLength(1);

      // the selection no longer has the denied namespace
      const reload = store.loadAll({ namespaces: ["a"], onLoadFailure: noop });

      expect(store.loadErrors).toEqual([]);

      await reload;

      expect(store.loadErrors).toEqual([]);
    });

    it("cannot be changed through what it returns", async () => {
      const store = new RealLoadItemsKubeObjectStore(
        { isNamespaced: true, list: vi.fn(listDenying("b")) },
        () => false,
      );

      await store.loadAll({ namespaces: ["a", "b"], onLoadFailure: noop });
      (store.loadErrors as Error[]).length = 0;

      expect(store.loadErrors).toHaveLength(1);
    });
  });

  describe("load and create deduplication", () => {
    const data = (uid: string, resourceVersion = "1", name = uid): KubeJsonApiDataFor<KubeObject> => ({
      apiVersion: "v1",
      kind: "Test",
      metadata: { uid, name, resourceVersion, selfLink: `/test/${uid}` },
    });

    function deferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((res) => {
        resolve = res;
      });

      return { promise, resolve };
    }

    it("does not insert a duplicate when concurrent load requests return the same object", async () => {
      const first = deferred<KubeObject | null>();
      const second = deferred<KubeObject | null>();
      const get = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const store = new FakeKubeObjectStore(() => [], { get });

      const firstLoad = store.load({ name: "test" });
      const secondLoad = store.load({ name: "test" });

      const object = new KubeObject(data("uid-1"));
      first.resolve(object);
      await firstLoad;

      second.resolve(new KubeObject(data("uid-1")));
      const secondResult = await secondLoad;

      expect(store.items).toHaveLength(1);
      expect(secondResult).toBe(object);
    });

    it("does not insert a duplicate when loadAll completes while load is pending", async () => {
      const request = deferred<KubeObject | null>();
      const listRequest = deferred<KubeObject[]>();
      const store = new FakeKubeObjectStore(() => [], {
        get: vi.fn().mockReturnValue(request.promise),
      });

      store.loadItems = () => listRequest.promise;

      const loading = store.load({ name: "test" });
      const loadingAll = store.loadAll();

      const listedObject = new KubeObject(data("uid-1"));
      listRequest.resolve([listedObject]);
      await loadingAll;

      request.resolve(new KubeObject(data("uid-1")));
      const result = await loading;

      expect(store.items).toHaveLength(1);
      expect(store.getById("uid-1")).toBe(listedObject);
      expect(result).toBe(listedObject);
    });

    it("preserves a newer object inserted by a watch event while load is pending", async () => {
      const request = deferred<KubeObject | null>();
      const store = new FakeKubeObjectStore(() => [], {
        get: vi.fn().mockReturnValue(request.promise),
        objectConstructor: KubeObject,
      });

      const loading = store.load({ name: "test" });

      store["eventsBuffer"].push({
        type: "MODIFIED",
        object: data("uid-1", "2"),
      });
      store["updateFromEventsBuffer"]();

      const watchedObject = store.getById("uid-1");
      request.resolve(new KubeObject(data("uid-1", "1")));

      const result = await loading;

      expect(store.items).toHaveLength(1);
      expect(store.getById("uid-1")).toBe(watchedObject);
      expect(result).toBe(watchedObject);
      expect(result.getResourceVersion()).toBe("2");
    });

    it("does not insert a duplicate when a watch ADDED event arrives before create resolves", async () => {
      const request = deferred<KubeObject | null>();
      const store = new FakeKubeObjectStore(() => [], {
        create: vi.fn().mockReturnValue(request.promise),
        objectConstructor: KubeObject,
      });

      const creating = store.create({ name: "test" });

      store["eventsBuffer"].push({
        type: "ADDED",
        object: data("uid-1", "1"),
      });
      store["updateFromEventsBuffer"]();

      const watchedObject = store.getById("uid-1");
      request.resolve(new KubeObject(data("uid-1", "1")));

      const result = await creating;

      expect(store.items).toHaveLength(1);
      expect(result).toBe(watchedObject);
      expect(store.getById("uid-1")).toBe(watchedObject);
    });
  });

  describe("updateFromEventsBuffer", () => {
    const data = (uid: string, resourceVersion = "1", name = uid): KubeJsonApiDataFor<KubeObject> => ({
      apiVersion: "v1",
      kind: "Test",
      metadata: { uid, name, resourceVersion, selfLink: `/test/${uid}` },
    });
    let store: FakeKubeObjectStore;
    let itemsChanged = vi.fn<() => void>();
    let stopObserving: () => void;

    beforeEach(() => {
      vi.useFakeTimers();
      store = new FakeKubeObjectStore(() => [], { objectConstructor: KubeObject });
      store.items.replace(["a", "b", "c", "d"].map((uid) => new KubeObject(data(uid))));
      itemsChanged = vi.fn<() => void>();
      stopObserving = observe(store.items, itemsChanged);
    });

    afterEach(() => {
      stopObserving();
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("replaces a modified middle item without moving it", () => {
      const before = store.getItems();

      store["eventsBuffer"].push({ type: "MODIFIED", object: { ...data("b", "2"), status: { ready: true } } });
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => item.getId())).toEqual(["a", "b", "c", "d"]);
      expect(store.items[1]).not.toBe(before[1]);
      expect(store.items[1]).toBeInstanceOf(KubeObject);
      expect(store.items[1].status).toEqual({ ready: true });
      expect(store.items[0]).toBe(before[0]);
      expect(store.items[2]).toBe(before[2]);
      expect(store.items[3]).toBe(before[3]);
    });

    it.each(["ADDED", "MODIFIED"] as const)(
      "keeps the object and does not publish a same-version %s replay",
      (type) => {
        const before = store.items[1];
        const construct = vi.spyOn(store.api, "objectConstructor");

        store["eventsBuffer"].push({ type, object: data("b") });
        store["updateFromEventsBuffer"]();

        expect(store.items[1]).toBe(before);
        expect(construct).not.toHaveBeenCalled();
        expect(itemsChanged).not.toHaveBeenCalled();
        expect(store["eventsBuffer"]).toHaveLength(0);
      },
    );

    it("does not treat empty resource versions as a replay", () => {
      const before = new KubeObject(data("b", ""));

      store.items.replace([before]);
      store["eventsBuffer"].push({ type: "MODIFIED", object: data("b", "") });
      store["updateFromEventsBuffer"]();

      expect(store.items[0]).not.toBe(before);
    });

    it("compacts two deletions without holes or sorting", () => {
      const before = store.getItems();
      const sort = vi.spyOn(store, "sortItems" as never);

      store["eventsBuffer"].push({ type: "DELETED", object: data("a") }, { type: "DELETED", object: data("c") });
      store["updateFromEventsBuffer"]();

      expect(store.getItems()).toEqual([before[1], before[3]]);
      expect(sort).not.toHaveBeenCalled();
    });

    it("sorts an inserted item into place", () => {
      const sort = vi.spyOn(store, "sortItems" as never);

      store["eventsBuffer"].push({ type: "ADDED", object: data("aa") });
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => item.getId())).toEqual(["a", "aa", "b", "c", "d"]);
      expect(sort).toHaveBeenCalledTimes(1);
    });

    it("does not sort a status-only modification", () => {
      const sort = vi.spyOn(store, "sortItems" as never);

      store["eventsBuffer"].push({ type: "MODIFIED", object: { ...data("b", "2"), status: { ready: true } } });
      store["updateFromEventsBuffer"]();

      expect(store.items[1].status).toEqual({ ready: true });
      expect(sort).not.toHaveBeenCalled();
    });

    it("sorts when the default sort key changes", () => {
      const sort = vi.spyOn(store, "sortItems" as never);

      store["eventsBuffer"].push({ type: "MODIFIED", object: data("b", "2", "z") });
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => item.getId())).toEqual(["a", "c", "d", "b"]);
      expect(sort).toHaveBeenCalledTimes(1);
    });

    it("ignores ERROR events without publishing items", () => {
      store["eventsBuffer"].push({ type: "ERROR" });
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => item.getId())).toEqual(["a", "b", "c", "d"]);
      expect(itemsChanged).not.toHaveBeenCalled();
    });

    it("warns and skips events without a uid", () => {
      const warn = vi.spyOn(store["dependencies"].logger, "warn");
      const event = { type: "MODIFIED" as const, object: data("") };

      store["eventsBuffer"].push(event);
      store["updateFromEventsBuffer"]();

      expect(warn).toHaveBeenCalledWith("[KUBE-STORE]: watch event did not have defined .metadata.uid, skipping", {
        event,
      });
      expect(itemsChanged).not.toHaveBeenCalled();
    });

    it("caps the list before sorting", () => {
      store = new FakeKubeObjectStore(() => [], { objectConstructor: KubeObject }, { bufferSize: 2 });
      store.items.replace(["b", "c"].map((uid) => new KubeObject(data(uid))));
      store["eventsBuffer"].push({ type: "ADDED", object: data("a") });
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => item.getId())).toEqual(["a", "c"]);
    });

    it("keeps every loaded item of a list longer than 50,000 when a watch event arrives", async () => {
      const count = 60_000;
      const loaded = Array.from({ length: count }, (_, index) => new KubeObject(data(`uid-${index}`)));

      store = new FakeKubeObjectStore(() => loaded, { objectConstructor: KubeObject });
      await store.loadAll();
      expect(store.items).toHaveLength(count);

      store["eventsBuffer"].push({ type: "ADDED", object: data("added") });
      store["updateFromEventsBuffer"]();

      expect(store.items).toHaveLength(count + 1);
      expect(store.items.some((item) => item.getId() === "uid-0")).toBe(true);
    });

    it("handles deletion, reinsertion and repeated updates of a uid in one batch", () => {
      store["eventsBuffer"].push(
        { type: "DELETED", object: data("b") },
        { type: "ADDED", object: data("b", "2") },
        { type: "MODIFIED", object: data("b", "3") },
        { type: "DELETED", object: data("a") },
        { type: "DELETED", object: data("a") },
        { type: "MODIFIED", object: data("d", "2") },
      );
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => [item.getId(), item.getResourceVersion()])).toEqual([
        ["b", "3"],
        ["c", "1"],
        ["d", "2"],
      ]);
    });

    it("rebuilds the index after items are replaced between flushes", () => {
      store["eventsBuffer"].push({ type: "MODIFIED", object: data("b", "2") });
      store["updateFromEventsBuffer"]();
      store.items.replace([new KubeObject(data("d")), new KubeObject(data("e"))]);
      store["eventsBuffer"].push({ type: "MODIFIED", object: data("e", "2") });
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => [item.getId(), item.getResourceVersion()])).toEqual([
        ["d", "1"],
        ["e", "2"],
      ]);
    });

    it("keeps sorting for an inherited custom comparator without a sort key", () => {
      class CustomSortStore extends FakeKubeObjectStore {
        protected sortItems(items: KubeObject[]) {
          return super.sortItems(items, [(item) => item.metadata.labels?.rank]);
        }
      }
      class InheritedSortStore extends CustomSortStore {}

      store = new InheritedSortStore(() => [], { objectConstructor: KubeObject });
      store.items.replace(
        ["a", "b"].map(
          (uid) => new KubeObject({ ...data(uid), metadata: { ...data(uid).metadata, labels: { rank: uid } } }),
        ),
      );
      const sort = vi.spyOn(store, "sortItems" as never);

      store["eventsBuffer"].push({
        type: "MODIFIED",
        object: { ...data("a", "2"), metadata: { ...data("a", "2").metadata, labels: { rank: "z" } } },
      });
      store["updateFromEventsBuffer"]();

      expect(store.items.map((item) => item.getId())).toEqual(["b", "a"]);
      expect(sort).toHaveBeenCalledTimes(1);
    });
  });

  describe("patch and update", () => {
    const data = (uid: string, resourceVersion = "1", name = uid): KubeJsonApiDataFor<KubeObject> => ({
      apiVersion: "v1",
      kind: "Test",
      metadata: { uid, name, resourceVersion, selfLink: `/test/${uid}` },
    });
    let returned: KubeJsonApiDataFor<KubeObject>;
    let store: FakeKubeObjectStore;

    beforeEach(() => {
      vi.useFakeTimers();
      store = new FakeKubeObjectStore(() => [], {
        objectConstructor: KubeObject,
        patch: async () => new KubeObject(returned),
        update: async () => new KubeObject(returned),
      });
      store.items.replace(["a", "b", "c", "d"].map((uid) => new KubeObject(data(uid))));
    });

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    const ids = () => store.items.map((item) => item.getId());
    const write = {
      patch: (item: KubeObject) => store.patch(item, []),
      update: (item: KubeObject) => store.update(item, {}),
    };

    describe.each(["patch", "update"] as const)("%s", (method) => {
      it("sorts when the sort key changes, and the list stays sorted through the watch replay", async () => {
        returned = data("b", "2", "z");
        await write[method](store.items[1]);

        expect(ids()).toEqual(["a", "c", "d", "b"]);

        store["eventsBuffer"].push({ type: "MODIFIED", object: data("b", "2", "z") });
        store["updateFromEventsBuffer"]();
        store["eventsBuffer"].push({ type: "MODIFIED", object: { ...data("b", "3", "z"), status: { ready: true } } });
        store["updateFromEventsBuffer"]();

        expect(ids()).toEqual(["a", "c", "d", "b"]);
        expect(store.items[3].getResourceVersion()).toBe("3");
      });

      it("replaces the item in place without sorting when the sort key does not change", async () => {
        const sort = vi.spyOn(store, "sortItems" as never);

        returned = { ...data("b", "2"), status: { ready: true } };
        await write[method](store.items[1]);

        expect(ids()).toEqual(["a", "b", "c", "d"]);
        expect(store.items[1].status).toEqual({ ready: true });
        expect(sort).not.toHaveBeenCalled();
      });

      it("sorts an item that was not in the store into place", async () => {
        returned = data("bb");
        await write[method](new KubeObject(data("bb")));

        expect(ids()).toEqual(["a", "b", "bb", "c", "d"]);
      });
    });
  });

  describe("subscribe", () => {
    const createWatchedStore = (watchReconnect?: WatchReconnect) => {
      const watchSignals: AbortSignal[] = [];
      const watchCallbacks: Array<(data: null, error: unknown) => void> = [];
      const watchOnConnects: Array<() => void> = [];
      const watch = vi.fn((opts: KubeApiWatchOptions<KubeObject, KubeJsonApiDataFor<KubeObject>>) => {
        // Like KubeApi.watch, which wraps the controller it is given
        const controller = new WrappedAbortController(opts.abortController);

        watchSignals.push(controller.signal);
        watchCallbacks.push(opts.callback as (data: null, error: unknown) => void);
        watchOnConnects.push(opts.onConnect ?? (() => {}));

        return () => controller.abort();
      });
      const loadItems = vi.fn((): KubeObject[] => []);
      const store = new FakeKubeObjectStore(
        loadItems,
        {
          isNamespaced: false,
          getResourceVersion: () => "1",
          watch,
        },
        undefined,
        watchReconnect,
      );

      return { store, watch, loadItems, watchSignals, watchCallbacks, watchOnConnects };
    };

    afterEach(() => {
      vi.useRealTimers();
    });

    it("aborts the watch request when the subscription is disposed", async () => {
      const { store, watchSignals } = createWatchedStore();

      await store.loadAll({});

      const unsubscribe = store.subscribe();

      expect(watchSignals).toHaveLength(1);
      expect(watchSignals[0].aborted).toBe(false);

      unsubscribe();

      expect(watchSignals[0].aborted).toBe(true);
    });

    it("aborts the watch request when the controller it was given aborts", async () => {
      const { store, watchSignals } = createWatchedStore();
      const abortController = new AbortController();

      await store.loadAll({});
      store.subscribe({ abortController });
      abortController.abort();

      expect(watchSignals).toHaveLength(1);
      expect(watchSignals[0].aborted).toBe(true);
    });

    it("does not start a watch for a controller that has already aborted", async () => {
      const { store, watch } = createWatchedStore();
      const abortController = new AbortController();

      await store.loadAll({});
      abortController.abort();
      store.subscribe({ abortController });

      expect(watch).not.toHaveBeenCalled();
    });

    it("aborts a watch request restarted after an error when the subscription is disposed", async () => {
      const { store, watchSignals, watchCallbacks } = createWatchedStore();

      await store.loadAll({});
      vi.useFakeTimers();

      const unsubscribe = store.subscribe();

      watchCallbacks[0](null, new Error("stream broke"));
      vi.advanceTimersByTime(5000);

      expect(watchSignals).toHaveLength(2);
      expect(watchSignals[1].aborted).toBe(false);

      unsubscribe();

      expect(watchSignals.every((signal) => signal.aborted)).toBe(true);
    });

    it("does not restart a watch request that failed because it was aborted", async () => {
      const { store, watch, watchCallbacks } = createWatchedStore();

      await store.loadAll({});
      vi.useFakeTimers();

      const unsubscribe = store.subscribe();

      unsubscribe();
      // the fetch of an aborted watch rejects with a DOMException
      watchCallbacks[0](null, new DOMException("signal is aborted without reason", "AbortError"));
      vi.advanceTimersByTime(60_000);

      expect(watch).toHaveBeenCalledTimes(1);
    });

    describe("with a reconnect coordinator", () => {
      const createWatchReconnect = () => {
        const scheduled: { reconnect: () => void; failures: number; cancel: ReturnType<typeof vi.fn> }[] = [];
        const watchReconnect = {
          schedule: vi.fn((reconnect: () => void, failures: number) => {
            const cancel = vi.fn();

            scheduled.push({ reconnect, failures, cancel });

            return cancel;
          }),
          connected: vi.fn(),
          isClusterUnreachable: false,
        };

        return { watchReconnect, scheduled };
      };

      it("leaves the restart of a failed watch to the coordinator, counting the failures in a row", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, watchCallbacks } = createWatchedStore(watchReconnect);

        await store.loadAll({});
        vi.useFakeTimers();
        store.subscribe();

        watchCallbacks[0](null, new Error("connection refused"));
        vi.advanceTimersByTime(60_000);
        expect(watch).toHaveBeenCalledTimes(1);
        expect(scheduled.map(({ failures }) => failures)).toEqual([1]);

        scheduled[0].reconnect();
        expect(watch).toHaveBeenCalledTimes(2);

        watchCallbacks[1](null, new Response(null, { status: 500 }));
        await vi.waitFor(() => expect(scheduled.map(({ failures }) => failures)).toEqual([1, 2]));
      });

      it("tells the coordinator of a connected watch and counts its failures from one again", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watchCallbacks, watchOnConnects } = createWatchedStore(watchReconnect);

        await store.loadAll({});
        store.subscribe();

        watchCallbacks[0](null, new Error("connection refused"));
        scheduled[0].reconnect();
        watchOnConnects[1]();
        expect(watchReconnect.connected).toHaveBeenCalledTimes(1);

        watchCallbacks[1](null, new Error("connection reset"));
        expect(scheduled.map(({ failures }) => failures)).toEqual([1, 1]);
      });

      it("cancels the waiting restart when the subscription is disposed", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watchCallbacks } = createWatchedStore(watchReconnect);

        await store.loadAll({});

        const unsubscribe = store.subscribe();

        watchCallbacks[0](null, new Error("connection refused"));
        unsubscribe();

        expect(scheduled[0].cancel).toHaveBeenCalled();
      });

      const statusBody = (code: number, message: string) =>
        JSON.stringify({ kind: "Status", apiVersion: "v1", status: "Failure", code, message });

      it("lists again before restarting a watch the API server failed twice with a 500 Status from the same resourceVersion", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);
        // what kine or k8s-dqlite make of a watch from a compacted revision
        const compacted = () =>
          new Response(statusBody(500, "failed to list /registry/events/ for revision 1"), {
            status: 500,
            headers: { "content-type": "application/json" },
          });

        await store.loadAll({});
        store.subscribe();
        expect(loadItems).toHaveBeenCalledTimes(1);

        // the first one may be transient: the watch restarts as it is
        watchCallbacks[0](null, compacted());
        await vi.waitFor(() => expect(scheduled).toHaveLength(1));
        scheduled[0].reconnect();
        expect(watch).toHaveBeenCalledTimes(2);
        expect(loadItems).toHaveBeenCalledTimes(1);

        // the same resourceVersion fails again
        watchCallbacks[1](null, compacted());
        await vi.waitFor(() => expect(scheduled).toHaveLength(2));
        scheduled[1].reconnect();

        await vi.waitFor(() => expect(watch).toHaveBeenCalledTimes(3));
        expect(loadItems).toHaveBeenCalledTimes(2);
      });

      it("keeps the store loaded when a single 500 Status comes while a list would fail too", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);

        await store.loadAll({});
        store.subscribe();
        // the storage times out: a list now would fail as the watch did, and reset the store
        loadItems.mockImplementation(() => {
          throw new Error("etcdserver: request timed out");
        });

        watchCallbacks[0](
          null,
          new Response(statusBody(500, "etcdserver: request timed out"), {
            status: 500,
            headers: { "content-type": "application/json" },
          }),
        );
        await vi.waitFor(() => expect(scheduled).toHaveLength(1));
        scheduled[0].reconnect();

        expect(watch).toHaveBeenCalledTimes(2);
        expect(loadItems).toHaveBeenCalledTimes(1);
        expect(store.isLoaded).toBe(true);
      });

      it("restarts a watch without listing again after a 500 Status that follows a connect", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks, watchOnConnects } = createWatchedStore(watchReconnect);
        const timedOut = () =>
          new Response(statusBody(500, "etcdserver: request timed out"), {
            status: 500,
            headers: { "content-type": "application/json" },
          });

        await store.loadAll({});
        store.subscribe();

        watchCallbacks[0](null, timedOut());
        await vi.waitFor(() => expect(scheduled).toHaveLength(1));
        scheduled[0].reconnect();
        watchOnConnects[1]();

        // the same resourceVersion, but the watch connected in between
        watchCallbacks[1](null, timedOut());
        await vi.waitFor(() => expect(scheduled).toHaveLength(2));
        scheduled[1].reconnect();

        expect(watch).toHaveBeenCalledTimes(3);
        expect(loadItems).toHaveBeenCalledTimes(1);
      });

      it("restarts a watch without listing again after a 500 Status that follows an event, for a watch without onConnect", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);
        const timedOut = () =>
          new Response(statusBody(500, "etcdserver: request timed out"), {
            status: 500,
            headers: { "content-type": "application/json" },
          });

        await store.loadAll({});
        store.subscribe();

        watchCallbacks[0](null, timedOut());
        await vi.waitFor(() => expect(scheduled).toHaveLength(1));
        scheduled[0].reconnect();

        // an event proves the watch connected, also when the API does not report it
        (watchCallbacks[1] as (data: unknown, error: unknown) => void)({ type: "ERROR", object: {} }, null);

        watchCallbacks[1](null, timedOut());
        await vi.waitFor(() => expect(scheduled).toHaveLength(2));
        scheduled[1].reconnect();

        expect(watch).toHaveBeenCalledTimes(3);
        expect(loadItems).toHaveBeenCalledTimes(1);
      });

      it("restarts a watch without listing again after a 500 that is not from the API server", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);

        await store.loadAll({});
        store.subscribe();

        // freelens-proxy, when it cannot reach the cluster
        watchCallbacks[0](null, new Response("dial tcp 10.0.0.1:443: i/o timeout\n", { status: 500 }));
        await vi.waitFor(() => expect(scheduled).toHaveLength(1));

        scheduled[0].reconnect();

        expect(watch).toHaveBeenCalledTimes(2);
        expect(loadItems).toHaveBeenCalledTimes(1);
      });

      it("lists again before restarting a watch that failed with an HTTP 410", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);

        await store.loadAll({});
        store.subscribe();

        watchCallbacks[0](null, new Response(statusBody(410, "too old resource version: 1 (2)"), { status: 410 }));
        expect(scheduled).toHaveLength(1);

        scheduled[0].reconnect();

        await vi.waitFor(() => expect(watch).toHaveBeenCalledTimes(2));
        expect(loadItems).toHaveBeenCalledTimes(2);
      });

      it("keeps the items while the list again fails, reports it once, and watches again once a list succeeds", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);
        const onLoadFailure = vi.fn();
        const object = (uid: string) =>
          new KubeObject({
            apiVersion: "v1",
            kind: "Test",
            metadata: { uid, name: uid, resourceVersion: "1", selfLink: `/test/${uid}` },
          });
        const timedOut = () =>
          new Response(statusBody(500, "etcdserver: request timed out"), {
            status: 500,
            headers: { "content-type": "application/json" },
          });

        loadItems.mockImplementation(() => [object("a"), object("b")]);
        await store.loadAll({});
        store.subscribe({ onLoadFailure });

        // the storage keeps failing: the watch twice, then every list
        loadItems.mockImplementation(() => {
          throw new Error("etcdserver: request timed out");
        });
        watchCallbacks[0](null, timedOut());
        await vi.waitFor(() => expect(scheduled).toHaveLength(1));
        scheduled[0].reconnect();
        watchCallbacks[1](null, timedOut());
        await vi.waitFor(() => expect(scheduled).toHaveLength(2));
        scheduled[1].reconnect();
        await vi.waitFor(() => expect(scheduled).toHaveLength(3));
        scheduled[2].reconnect();
        await vi.waitFor(() => expect(scheduled).toHaveLength(4));

        expect(loadItems).toHaveBeenCalledTimes(3);
        expect(watch).toHaveBeenCalledTimes(2);
        expect(store.items.map((item) => item.getId())).toEqual(["a", "b"]);
        expect(store.isLoaded).toBe(true);
        expect(onLoadFailure).toHaveBeenCalledTimes(1);

        // the storage is back
        loadItems.mockImplementation(() => [object("a"), object("b"), object("c")]);
        scheduled[3].reconnect();

        await vi.waitFor(() => expect(watch).toHaveBeenCalledTimes(3));
        expect(store.items.map((item) => item.getId())).toEqual(["a", "b", "c"]);
        expect(onLoadFailure).toHaveBeenCalledTimes(1);
      });

      it("holds the error of a list again that fails until a list succeeds", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, watch, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);
        const onLoadFailure = vi.fn();
        const timedOut = new Error("etcdserver: request timed out");

        await store.loadAll({});
        store.subscribe({ onLoadFailure });

        loadItems.mockImplementation(() => {
          throw timedOut;
        });
        watchCallbacks[0](null, new Response(statusBody(410, "too old resource version: 1 (2)"), { status: 410 }));
        scheduled[0].reconnect();
        await vi.waitFor(() => expect(scheduled).toHaveLength(2));

        expect(store.loadErrors).toHaveLength(1);
        expect(store.loadErrors[0].cause).toBe(timedOut);
        expect(onLoadFailure).toHaveBeenCalledExactlyOnceWith(store.loadErrors[0]);

        // a load of the store meanwhile replaces it, and the next failure adds it again, once
        loadItems.mockImplementationOnce(() => []);
        await store.loadAll({});
        expect(store.loadErrors).toEqual([]);

        scheduled[1].reconnect();
        await vi.waitFor(() => expect(scheduled).toHaveLength(3));

        expect(store.loadErrors).toHaveLength(1);
        expect(onLoadFailure).toHaveBeenCalledTimes(1);

        loadItems.mockImplementation(() => []);
        scheduled[2].reconnect();
        await vi.waitFor(() => expect(watch).toHaveBeenCalledTimes(2));

        expect(store.loadErrors).toEqual([]);
      });

      it("removes the error of a list that fails when the subscription ends", async () => {
        const { watchReconnect, scheduled } = createWatchReconnect();
        const { store, loadItems, watchCallbacks } = createWatchedStore(watchReconnect);
        const timedOut = new Error("etcdserver: request timed out");

        await store.loadAll({});

        const unsubscribe = store.subscribe({ onLoadFailure: vi.fn() });

        loadItems.mockImplementation(() => {
          throw timedOut;
        });
        watchCallbacks[0](null, new Response(statusBody(410, "too old resource version: 1 (2)"), { status: 410 }));
        scheduled[0].reconnect();
        await vi.waitFor(() => expect(scheduled).toHaveLength(2));

        expect(store.loadErrors).toHaveLength(1);
        expect(store.loadErrors[0].cause).toBe(timedOut);

        unsubscribe();

        expect(store.loadErrors).toEqual([]);
      });

      it("does not restart a watch disposed while the body of its 500 is read", async () => {
        const { watchReconnect } = createWatchReconnect();
        const { store, watchCallbacks } = createWatchedStore(watchReconnect);

        await store.loadAll({});

        const unsubscribe = store.subscribe();

        watchCallbacks[0](null, new Response(statusBody(500, "internal error"), { status: 500 }));
        unsubscribe();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(watchReconnect.schedule).not.toHaveBeenCalled();
      });

      it("still stops for a 404", async () => {
        const { watchReconnect } = createWatchReconnect();
        const { store, watchCallbacks } = createWatchedStore(watchReconnect);

        await store.loadAll({});
        store.subscribe();

        watchCallbacks[0](null, new Response(null, { status: 404 }));

        expect(watchReconnect.schedule).not.toHaveBeenCalled();
      });
    });
  });

  describe("subscribeObject", () => {
    const objectData = (name: string, resourceVersion: string, uid = `${name}-uid`) => ({
      apiVersion: "v1",
      kind: "Foo",
      metadata: {
        name,
        resourceVersion,
        uid,
        namespace: "default",
        selfLink: `/api/v1/namespaces/default/foos/${name}`,
      },
    });

    const createObjectStore = () => {
      const watchSignals: AbortSignal[] = [];
      const watchCallbacks: Array<KubeApiWatchCallback<KubeJsonApiDataFor<KubeObject>>> = [];
      const watch = vi.fn((opts: KubeApiWatchOptions<KubeObject, KubeJsonApiDataFor<KubeObject>>) => {
        const controller = new WrappedAbortController(opts.abortController);

        watchSignals.push(controller.signal);
        watchCallbacks.push(opts.callback as KubeApiWatchCallback<KubeJsonApiDataFor<KubeObject>>);

        return () => controller.abort();
      });
      const list = vi.fn(async () => [] as KubeObject[]);
      const setResourceVersion = vi.fn();
      const store = new FakeKubeObjectStore(() => [], {
        isNamespaced: true,
        objectConstructor: KubeObject,
        getResourceVersion: () => "1",
        list,
        setResourceVersion,
        watch,
      });

      return { store, watch, watchSignals, watchCallbacks, list, setResourceVersion };
    };

    it("watches only the object, from the resourceVersion the caller already read", () => {
      const { store, watch, setResourceVersion } = createObjectStore();

      store.subscribeObject({ name: "some-object", namespace: "default", resourceVersion: "42" });

      expect(setResourceVersion).toHaveBeenCalledWith("object/default/some-object", "42");
      expect(watch).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          namespace: "default",
          query: { fieldSelector: "metadata.name=some-object" },
          resourceVersionKey: "object/default/some-object",
        }),
      );
    });

    it("updates the object from a watch event before the store is otherwise loaded", () => {
      const { store, watchCallbacks } = createObjectStore();
      const initial = new KubeObject(objectData("some-object", "1"));

      store.items.replace([initial]);
      store.subscribeObject({ name: "some-object", namespace: "default" });

      watchCallbacks[0]({ type: "MODIFIED", object: objectData("some-object", "2") }, null);
      store["updateFromEventsBuffer"]();

      expect(store.items).toHaveLength(1);
      expect(store.items[0]).not.toBe(initial);
      expect(store.items[0].metadata.resourceVersion).toBe("2");
    });

    it("aborts the object watch when the subscription is disposed", () => {
      const { store, watchSignals } = createObjectStore();
      const unsubscribe = store.subscribeObject({ name: "some-object", namespace: "default" });

      expect(watchSignals[0].aborted).toBe(false);

      unsubscribe();

      expect(watchSignals[0].aborted).toBe(true);
    });

    it("reloads only the object after the watch resourceVersion is too old", async () => {
      const { store, watch, watchCallbacks, list, setResourceVersion } = createObjectStore();
      const reloaded = objectData("some-object", "3");

      list.mockResolvedValue([new KubeObject(reloaded)]);
      store.items.replace([new KubeObject(objectData("some-object", "1"))]);
      store.subscribeObject({ name: "some-object", namespace: "default" });

      vi.useFakeTimers();
      watchCallbacks[0](null, new Response(null, { status: 410 }));
      await vi.advanceTimersByTimeAsync(5000);

      expect(watch).toHaveBeenCalledTimes(2);

      expect(list).toHaveBeenCalledExactlyOnceWith(
        { namespace: "default", resourceVersionKey: "object/default/some-object", reqInit: expect.any(Object) },
        { fieldSelector: "metadata.name=some-object" },
      );
      expect(store.items[0].metadata.resourceVersion).toBe("3");
      expect(setResourceVersion).not.toHaveBeenCalledWith("default", expect.anything());
    });
  });

  describe("namespace filtering", () => {
    const createObject = (name: string, namespace?: string) =>
      new KubeObject({
        apiVersion: "v1",
        kind: "Foo",
        metadata: {
          name,
          resourceVersion: "1",
          uid: `${namespace}-${name}`,
          namespace,
          selfLink: `/some/${namespace}/${name}`,
        },
      });

    const inA = createObject("in-a", "a");
    const inB = createObject("in-b", "b");
    const clusterWide = createObject("cluster-wide");
    const inC = createObject("in-c", "c");

    const createStore = (contextNamespaces: string[]) => {
      const store = new KubeObjectStore<KubeObject>(
        {
          context: {
            allNamespaces: ["a", "b", "c"],
            contextNamespaces,
            hasSelectedAll: false,
            isGlobalWatchEnabled: () => true,
            isLoadingAll: () => false,
          },
          logger: { debug: noop, error: noop, info: noop, silly: noop, warn: noop },
        },
        {} as KubeApi<KubeObject>,
      );

      store.items.replace([inA, inB, clusterWide, inC]);

      return store;
    };

    it("keeps the objects of the context namespaces and the cluster-wide ones in store order", () => {
      expect(createStore(["c", "a"]).contextItems).toEqual([inA, clusterWide, inC]);
      expect(createStore([]).contextItems).toEqual([clusterWide]);
    });

    it("returns the objects of the given namespaces in store order, without the cluster-wide ones", () => {
      const store = createStore([]);

      expect(store.getAllByNs(["c", "a"])).toEqual([inA, inC]);
      expect(store.getAllByNs("b")).toEqual([inB]);
      expect(store.getAllByNs("none")).toEqual([]);
    });

    it("returns every object for no namespaces unless strict", () => {
      const store = createStore([]);

      expect(store.getAllByNs([])).toEqual([inA, inB, clusterWide, inC]);
      expect(store.getAllByNs([], true)).toEqual([]);
    });
  });

  describe("lookups by id and path", () => {
    const createObject = (name: string, uid: string, selfLink: string) =>
      new KubeObject({
        apiVersion: "v1",
        kind: "Foo",
        metadata: { name, resourceVersion: "1", uid, namespace: "default", selfLink },
      });

    const first = createObject("first", "uid-1", "/path/1");
    const second = createObject("second", "uid-2", "/path/2");
    const sameAsFirst = createObject("same-as-first", "uid-1", "/path/1");

    const createStore = () => {
      const store = new FakeKubeObjectStore(() => [], {});

      store.items.replace([first, second, sameAsFirst]);

      return store;
    };

    it("returns the first object of an id or a path, as a find over the items does", () => {
      const store = createStore();

      expect(store.getById("uid-1")).toBe(first);
      expect(store.getById("uid-2")).toBe(second);
      expect(store.getById("none")).toBeUndefined();
      expect(store.getByPath("/path/1")).toBe(first);
      expect(store.getByPath("/path/2")).toBe(second);
      expect(store.getByPath("/none")).toBeUndefined();
    });

    it("follows added, replaced and removed objects", () => {
      const store = createStore();
      const third = createObject("third", "uid-3", "/path/3");
      const newSecond = createObject("second", "uid-2", "/path/2");

      expect(store.getById("uid-3")).toBeUndefined();

      store.items.push(third);
      store.items[1] = newSecond;
      store.items.remove(first);

      expect(store.getById("uid-3")).toBe(third);
      expect(store.getByPath("/path/2")).toBe(newSecond);
      expect(store.getById("uid-1")).toBe(sameAsFirst);
      expect(store.getByPath("/path/1")).toBe(sameAsFirst);
    });
  });
});
