/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { flushPromises } from "@freelensapp/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import pathExistsInjectable from "../../../common/fs/path-exists.injectable";
import readJsonFileInjectable from "../../../common/fs/read-json-file.injectable";
import writeJsonFileInjectable from "../../../common/fs/write-json-file.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import clustersStateInjectable from "../../cluster/storage/common/state.injectable";
import directoryForLensLocalStorageInjectable from "./directory-for-lens-local-storage.injectable";
import handleWriteFrameLocalStorageInjectable from "./handle-write-frame-local-storage.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { WriteFrameLocalStorageRequest } from "../common/channels";

describe("the channel listener that writes the local storage of a frame", () => {
  let di: DiContainer;

  const request = (body: unknown) =>
    di.inject(handleWriteFrameLocalStorageInjectable).handler(body as WriteFrameLocalStorageRequest);

  const readFile = (path: string) => di.inject(readJsonFileInjectable)(path);
  const fileExists = (path: string) => di.inject(pathExistsInjectable)(path);

  beforeEach(() => {
    di = getDiForUnitTesting();

    di.override(directoryForLensLocalStorageInjectable, () => "/some-local-storage");

    const cluster = new Cluster({
      id: "some-cluster-id",
      contextName: "some-context",
      kubeConfigPath: "/some/kubeconfig",
    });

    di.inject(clustersStateInjectable).set(cluster.id, cluster);
  });

  it("writes the state of the application to app.json", async () => {
    expect(await request({ storage: { type: "app" }, state: { some: "app-state" } })).toEqual({
      callWasSuccessful: true,
    });
    expect(await readFile("/some-local-storage/app.json")).toEqual({ some: "app-state" });
  });

  it("writes the state of a cluster it knows to the file named by its id", async () => {
    expect(
      await request({ storage: { type: "cluster", clusterId: "some-cluster-id" }, state: { some: "cluster-state" } }),
    ).toEqual({ callWasSuccessful: true });
    expect(await readFile("/some-local-storage/some-cluster-id.json")).toEqual({ some: "cluster-state" });
  });

  it("replaces the state that the file held", async () => {
    await request({ storage: { type: "app" }, state: { some: "app-state", other: "value" } });
    await request({ storage: { type: "app" }, state: { some: "new-app-state" } });

    expect(await readFile("/some-local-storage/app.json")).toEqual({ some: "new-app-state" });
  });

  it("refuses a cluster it does not know, without writing a file", async () => {
    expect(await request({ storage: { type: "cluster", clusterId: "some-unknown-cluster-id" }, state: {} })).toEqual({
      callWasSuccessful: false,
      error: 'There is no cluster with the id "some-unknown-cluster-id".',
    });
    expect(await fileExists("/some-local-storage/some-unknown-cluster-id.json")).toBe(false);
  });

  it.each([
    ["a path", "/some-local-storage/app.json"],
    ["null", null],
    ["an unknown type", { type: "some-other-type" }],
    ["a cluster whose id is not a string", { type: "cluster", clusterId: 42 }],
  ])("refuses %s as the storage, without writing a file", async (_, storage) => {
    const writeJsonFile = vi.fn();

    di.override(writeJsonFileInjectable, () => writeJsonFile);

    expect(await request({ storage, state: {} })).toEqual({
      callWasSuccessful: false,
      error: "The local storage is neither the application's nor a cluster's.",
    });
    expect(writeJsonFile).not.toHaveBeenCalled();
  });

  it.each([
    ["null", null],
    ["an array", []],
    ["a string", "some-state"],
  ])("refuses %s as the state, without writing a file", async (_, state) => {
    const writeJsonFile = vi.fn();

    di.override(writeJsonFileInjectable, () => writeJsonFile);

    expect(await request({ storage: { type: "app" }, state })).toEqual({
      callWasSuccessful: false,
      error: "The state is not an object.",
    });
    expect(writeJsonFile).not.toHaveBeenCalled();
  });

  it("refuses a request that is not an object", async () => {
    expect(await request("some-request")).toEqual({
      callWasSuccessful: false,
      error: "The request is not an object.",
    });
  });

  it("answers with the error when writing fails", async () => {
    di.override(writeJsonFileInjectable, () => () => Promise.reject(new Error("some-error")));

    expect(await request({ storage: { type: "app" }, state: {} })).toEqual({
      callWasSuccessful: false,
      error: "Error: some-error",
    });
  });

  describe("given writes that wait until they are let go", () => {
    let started: string[];
    let letGo: Map<string, () => void>;

    beforeEach(() => {
      started = [];
      letGo = new Map();

      di.override(
        writeJsonFileInjectable,
        () => (path: string, state: unknown) =>
          new Promise<void>((resolve) => {
            const name = `${path} ${JSON.stringify(state)}`;

            started.push(name);
            letGo.set(name, resolve);
          }),
      );
    });

    it("writes a file only after the write of the same file before it has finished, in the order of the requests", async () => {
      const first = request({ storage: { type: "app" }, state: { write: 1 } });
      const second = request({ storage: { type: "app" }, state: { write: 2 } });
      const third = request({ storage: { type: "app" }, state: { write: 3 } });

      await flushPromises();
      expect(started).toEqual(['/some-local-storage/app.json {"write":1}']);

      letGo.get('/some-local-storage/app.json {"write":1}')?.();
      await first;
      await flushPromises();
      expect(started).toEqual(['/some-local-storage/app.json {"write":1}', '/some-local-storage/app.json {"write":2}']);

      letGo.get('/some-local-storage/app.json {"write":2}')?.();
      await second;
      await flushPromises();
      letGo.get('/some-local-storage/app.json {"write":3}')?.();
      await third;

      expect(started).toEqual([
        '/some-local-storage/app.json {"write":1}',
        '/some-local-storage/app.json {"write":2}',
        '/some-local-storage/app.json {"write":3}',
      ]);
    });

    it("writes the file of another storage without waiting", async () => {
      void request({ storage: { type: "app" }, state: { write: 1 } });
      void request({ storage: { type: "cluster", clusterId: "some-cluster-id" }, state: { write: 2 } });

      await flushPromises();

      expect(started).toEqual([
        '/some-local-storage/app.json {"write":1}',
        '/some-local-storage/some-cluster-id.json {"write":2}',
      ]);
    });

    it("writes the next request after a write that failed", async () => {
      di.override(writeJsonFileInjectable, () => {
        let calls = 0;

        return () => (++calls === 1 ? Promise.reject(new Error("some-error")) : Promise.resolve());
      });

      const first = request({ storage: { type: "app" }, state: { write: 1 } });
      const second = request({ storage: { type: "app" }, state: { write: 2 } });

      expect(await first).toEqual({ callWasSuccessful: false, error: "Error: some-error" });
      expect(await second).toEqual({ callWasSuccessful: true });
    });
  });
});
