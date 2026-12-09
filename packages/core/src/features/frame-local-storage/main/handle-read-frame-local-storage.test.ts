/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import readJsonFileInjectable from "../../../common/fs/read-json-file.injectable";
import writeFileInjectable from "../../../common/fs/write-file.injectable";
import writeJsonFileInjectable from "../../../common/fs/write-json-file.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import clustersStateInjectable from "../../cluster/storage/common/state.injectable";
import directoryForLensLocalStorageInjectable from "./directory-for-lens-local-storage.injectable";
import handleReadFrameLocalStorageInjectable from "./handle-read-frame-local-storage.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { FrameLocalStorage } from "../common/channels";

describe("the channel listener that reads the local storage of a frame", () => {
  let di: DiContainer;

  const request = (storage: unknown) =>
    di.inject(handleReadFrameLocalStorageInjectable).handler(storage as FrameLocalStorage);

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

  describe("given the files of the application and of a cluster", () => {
    beforeEach(async () => {
      const writeJsonFile = di.inject(writeJsonFileInjectable);

      await writeJsonFile("/some-local-storage/app.json", { some: "app-state" });
      await writeJsonFile("/some-local-storage/some-cluster-id.json", { some: "cluster-state" });
    });

    it("answers with the state of the application from app.json", async () => {
      expect(await request({ type: "app" })).toEqual({
        callWasSuccessful: true,
        response: { some: "app-state" },
      });
    });

    it("answers with the state of a cluster it knows from the file named by its id", async () => {
      expect(await request({ type: "cluster", clusterId: "some-cluster-id" })).toEqual({
        callWasSuccessful: true,
        response: { some: "cluster-state" },
      });
    });
  });

  it("answers with an empty state when the file is missing", async () => {
    expect(await request({ type: "app" })).toEqual({ callWasSuccessful: true, response: {} });
  });

  it("answers with an empty state when the file is not JSON", async () => {
    await di.inject(writeFileInjectable)("/some-local-storage/app.json", "{ not json");

    expect(await request({ type: "app" })).toEqual({ callWasSuccessful: true, response: {} });
  });

  it("answers with an empty state when the file holds JSON that is not an object", async () => {
    await di.inject(writeFileInjectable)("/some-local-storage/app.json", "42");

    expect(await request({ type: "app" })).toEqual({ callWasSuccessful: true, response: {} });
  });

  it("refuses a cluster it does not know, without reading its file", async () => {
    const readJsonFile = vi.fn();

    di.override(readJsonFileInjectable, () => readJsonFile);

    expect(await request({ type: "cluster", clusterId: "some-unknown-cluster-id" })).toEqual({
      callWasSuccessful: false,
      error: 'There is no cluster with the id "some-unknown-cluster-id".',
    });
    expect(readJsonFile).not.toHaveBeenCalled();
  });

  it.each([
    ["a path", "/some-local-storage/app.json"],
    ["null", null],
    ["an object without a type", {}],
    ["an unknown type", { type: "some-other-type" }],
    ["a cluster without an id", { type: "cluster" }],
    ["a cluster whose id is not a string", { type: "cluster", clusterId: 42 }],
  ])("refuses %s, without reading a file", async (_, storage) => {
    const readJsonFile = vi.fn();

    di.override(readJsonFileInjectable, () => readJsonFile);

    expect(await request(storage)).toEqual({
      callWasSuccessful: false,
      error: "The local storage is neither the application's nor a cluster's.",
    });
    expect(readJsonFile).not.toHaveBeenCalled();
  });
});
