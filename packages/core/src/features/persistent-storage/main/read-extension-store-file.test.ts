/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import os from "node:os";
import path from "node:path";
import Conf from "conf";
import fse from "fs-extra";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import readExtensionStoreFileInjectable from "./read-extension-store-file.injectable";

import type { ExtensionPersistentStorageReadOptions } from "../common/extension-storage";
import type { ReadExtensionStoreFile } from "./read-extension-store-file.injectable";

const temporaryCopies = async () =>
  (await fse.readdir(os.tmpdir())).filter((name) => name.startsWith("freelens-extension-store-"));

describe("reading the file of an extension store without writing it", () => {
  let workDir: string;
  let cwd: string;
  let filePath: string;
  let readExtensionStoreFile: ReadExtensionStoreFile;
  let copiesBefore: string[];

  const read = (options: ExtensionPersistentStorageReadOptions = {}) =>
    readExtensionStoreFile({ filePath, configName: "some-store", options });

  beforeEach(async () => {
    workDir = await fse.mkdtemp(path.join(os.tmpdir(), "freelens-read-extension-store-file-"));
    cwd = path.join(workDir, "extension-store", "some-extension");
    filePath = path.join(cwd, "some-store.json");

    const di = getDiForUnitTesting();

    di.unoverride(readExtensionStoreFileInjectable);
    readExtensionStoreFile = di.inject(readExtensionStoreFileInjectable);
    copiesBefore = await temporaryCopies();
  });

  afterEach(async () => {
    await fse.remove(workDir);
  });

  describe("given a file without the version of conf and without some of the defaults", () => {
    const content = '{"token":"from-file","nested":{"a":1}}';

    beforeEach(async () => {
      await fse.ensureDir(cwd);
      await fse.writeFile(filePath, content);
    });

    it("answers with the file over the defaults", () => {
      expect(read({ defaults: { token: "default", other: "default" } })).toEqual({
        token: "from-file",
        nested: { a: 1 },
        other: "default",
      });
    });

    it("leaves the file byte for byte the same, without the defaults or a version", async () => {
      read({ defaults: { token: "default", other: "default" }, projectVersion: "1.2.3" });

      expect(await fse.readFile(filePath, "utf-8")).toBe(content);
    });

    it("leaves nothing else in the directory", async () => {
      read({ defaults: { other: "default" } });

      expect(await fse.readdir(cwd)).toEqual(["some-store.json"]);
    });

    it("leaves no copy behind", async () => {
      read();

      expect(await temporaryCopies()).toEqual(copiesBefore);
    });
  });

  describe("given a file with the version conf recorded", () => {
    beforeEach(async () => {
      await fse.ensureDir(cwd);
      await fse.writeJson(filePath, { __internal__: { migrations: { version: "1.0.0" } }, token: "from-file" });
    });

    it("answers without the bookkeeping of conf", () => {
      expect(read()).toEqual({ token: "from-file" });
    });
  });

  describe("given no file", () => {
    it("answers with the defaults", () => {
      expect(read({ defaults: { token: "default" } })).toEqual({ token: "default" });
    });

    it("leaves the file missing, and does not create its directory", async () => {
      read({ defaults: { token: "default" }, projectVersion: "1.2.3" });

      expect(await fse.pathExists(cwd)).toBe(false);
    });

    it("leaves no copy behind", async () => {
      read({ defaults: { token: "default" } });

      expect(await temporaryCopies()).toEqual(copiesBefore);
    });
  });

  describe("given a file that is not JSON", () => {
    beforeEach(async () => {
      await fse.ensureDir(cwd);
      await fse.writeFile(filePath, "not json");
    });

    it("throws, as conf does", () => {
      expect(() => read()).toThrow();
    });

    it("leaves the file as it is, even when the store clears an invalid config", async () => {
      expect(read({ clearInvalidConfig: true, defaults: { token: "default" } })).toEqual({ token: "default" });
      expect(await fse.readFile(filePath, "utf-8")).toBe("not json");
    });

    it("leaves no copy behind", async () => {
      expect(() => read()).toThrow();
      expect(await temporaryCopies()).toEqual(copiesBefore);
    });
  });

  describe("given a file conf encrypted", () => {
    let content: Buffer;

    beforeEach(async () => {
      const config = new Conf<{ token: string }>({
        projectName: "lens",
        cwd,
        configName: "some-store",
        encryptionKey: "some-key",
      });

      config.set("token", "secret");
      content = await fse.readFile(filePath);
    });

    it("decrypts it with the key", () => {
      expect(read({ encryptionKey: "some-key" })).toEqual({ token: "secret" });
    });

    it("leaves the file byte for byte the same", async () => {
      read({ encryptionKey: "some-key" });

      expect((await fse.readFile(filePath)).equals(content)).toBe(true);
    });
  });

  describe("given another extension", () => {
    beforeEach(async () => {
      await fse.ensureDir(cwd);
      await fse.writeJson(path.join(cwd, "some-store.yaml"), { token: "from-yaml" });
      filePath = path.join(cwd, "some-store.yaml");
    });

    it("reads the file of that extension", () => {
      expect(read({ fileExtension: "yaml" })).toEqual({ token: "from-yaml" });
    });
  });
});
