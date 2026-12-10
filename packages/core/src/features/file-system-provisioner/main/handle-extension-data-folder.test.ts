/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ensureDirInjectable from "../../../common/fs/ensure-dir.injectable";
import pathExistsInjectable from "../../../common/fs/path-exists.injectable";
import { registeredExtensionsInjectable } from "../../../extensions/extension-loader/file-system-provisioner-store/registered-extensions.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import directoryForExtensionDataInjectable from "./directory-for-extension-data.injectable";
import ensureHashedDirectoryForExtensionInjectable from "./ensure-hashed-directory-for-extension.injectable";
import handleExtensionDataFolderInjectable from "./handle-extension-data-folder.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

describe("the channel listener that answers with the data folder of an extension", () => {
  let di: DiContainer;

  const request = (storeName: unknown) => di.inject(handleExtensionDataFolderInjectable).handler(storeName as string);
  const hashedFolder = /^\/some-extension-data\/[0-9a-f]{64}$/;

  beforeEach(() => {
    di = getDiForUnitTesting();

    di.override(directoryForExtensionDataInjectable, () => "/some-extension-data");
  });

  describe("given a store name that has no folder yet", () => {
    let folder: string;

    beforeEach(async () => {
      const result = await request("some-store-name");

      if (!result.callWasSuccessful) {
        throw new Error(result.error);
      }

      folder = result.response;
    });

    it("answers with a hashed folder directly in the directory for extension data", () => {
      expect(folder).toMatch(hashedFolder);
    });

    it("creates the folder", async () => {
      expect(await di.inject(pathExistsInjectable)(folder)).toBe(true);
    });

    it("records the folder for the store name", () => {
      expect(di.inject(registeredExtensionsInjectable).get("some-store-name")).toBe(folder);
    });

    it("answers with the same folder when asked again", async () => {
      expect(await request("some-store-name")).toEqual({ callWasSuccessful: true, response: folder });
    });

    it("answers with the same folder that main itself gets for the store name", async () => {
      expect(await di.inject(ensureHashedDirectoryForExtensionInjectable)("some-store-name")).toBe(folder);
    });

    it("answers with another folder for another store name", async () => {
      const other = await request("some-other-store-name");

      expect(other).toEqual({ callWasSuccessful: true, response: expect.stringMatching(hashedFolder) });
      expect(other).not.toEqual({ callWasSuccessful: true, response: folder });
    });
  });

  it("answers with the folder recorded for the store name, as after a restart", async () => {
    runInAction(() => {
      di.inject(registeredExtensionsInjectable).set("some-store-name", "/some-extension-data/some-recorded-folder");
    });

    expect(await request("some-store-name")).toEqual({
      callWasSuccessful: true,
      response: "/some-extension-data/some-recorded-folder",
    });
    expect(await di.inject(pathExistsInjectable)("/some-extension-data/some-recorded-folder")).toBe(true);
  });

  it("answers with one folder to requests for the same store name made at the same time", async () => {
    const [first, second] = await Promise.all([request("some-store-name"), request("some-store-name")]);

    expect(first).toEqual({ callWasSuccessful: true, response: expect.stringMatching(hashedFolder) });
    expect(second).toEqual(first);
  });

  it.each(["../../some-outside-directory", "/some-absolute-path", "some/nested/path", "..", ""])(
    "keeps the store name %j out of the path of the folder",
    async (storeName) => {
      expect(await request(storeName)).toEqual({
        callWasSuccessful: true,
        response: expect.stringMatching(hashedFolder),
      });
    },
  );

  it.each([
    ["a number", 42],
    ["null", null],
    ["undefined", undefined],
    ["an object", { storeName: "some-store-name" }],
    ["an array", ["some-store-name"]],
  ])("refuses a store name that is %s, without recording or creating a folder", async (_, storeName) => {
    const ensureDir = vi.fn();

    di.override(ensureDirInjectable, () => ensureDir);

    expect(await request(storeName)).toEqual({
      callWasSuccessful: false,
      error: "The store name of an extension must be a string",
    });
    expect(di.inject(registeredExtensionsInjectable).size).toBe(0);
    expect(ensureDir).not.toHaveBeenCalled();
  });

  it("answers with the message of the error when the folder cannot be created", async () => {
    di.override(ensureDirInjectable, () => () => Promise.reject(new Error("EACCES: permission denied")));

    expect(await request("some-store-name")).toEqual({
      callWasSuccessful: false,
      error: "EACCES: permission denied",
    });
  });
});
