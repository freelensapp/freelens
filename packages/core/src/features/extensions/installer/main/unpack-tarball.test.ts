/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import os from "node:os";
import path from "node:path";
import fse from "fs-extra";
import { create, extract } from "tar";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import directoryForTempInjectable from "../../../../common/app-paths/directory-for-temp/directory-for-temp.injectable";
import extractTarInjectable from "../../../../main/fs/extract-tar.injectable";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import extensionsRootInjectable from "../common/extensions-root.injectable";
import extensionDownloadsDirectoryInjectable from "./extension-downloads-directory.injectable";
import stageExtensionTarballInjectable from "./stage-tarball.injectable";
import unpackExtensionTarballInjectable from "./unpack-tarball.injectable";

import type { StageExtensionTarball } from "./stage-tarball.injectable";
import type { UnpackExtensionTarball } from "./unpack-tarball.injectable";

const manifest = { name: "my-extension", version: "0.1.0", main: "dist/main.js", engines: { freelens: "^2.0.0" } };

describe("unpacking an extension tarball in main", () => {
  let workDir: string;
  let downloads: string;
  let extensionsRoot: string;
  let buildDirectory: string;
  let unpackExtensionTarball: UnpackExtensionTarball;
  let stageExtensionTarball: StageExtensionTarball;

  // A tarball in the downloads directory, of the files given, all below
  // `package/` as `npm pack` makes it unless `topFolder` is false.
  const tarballOf = async (
    files: Record<string, unknown>,
    { topFolder = true, name = "my-extension.tgz", directory = downloads } = {},
  ) => {
    const source = path.join(workDir, "source");
    const base = topFolder ? path.join(source, "package") : source;

    await fse.remove(source);

    for (const [file, content] of Object.entries(files)) {
      await fse.outputFile(path.join(base, file), typeof content === "string" ? content : JSON.stringify(content));
    }

    const tarball = path.join(directory, name);

    await fse.ensureDir(directory);
    await create({ gzip: true, file: tarball, cwd: source }, await fse.readdir(source));

    return tarball;
  };

  beforeEach(async () => {
    workDir = await fse.mkdtemp(path.join(os.tmpdir(), "freelens-unpack-tarball-"));
    extensionsRoot = path.join(workDir, "extensions");
    buildDirectory = path.join(extensionsRoot, "my-extension", "0.1.0-0123abcd");

    const di = getDiForUnitTesting();

    di.override(directoryForTempInjectable, () => path.join(workDir, "temp"));
    di.override(extensionsRootInjectable, () => extensionsRoot);
    di.override(extractTarInjectable, () => (file, opts) => extract({ file, ...opts }));

    downloads = di.inject(extensionDownloadsDirectoryInjectable);
    unpackExtensionTarball = di.inject(unpackExtensionTarballInjectable);
    stageExtensionTarball = di.inject(stageExtensionTarballInjectable);
  });

  afterEach(async () => {
    await fse.remove(workDir);
  });

  it("takes the downloads directory from the app paths", () => {
    expect(downloads).toBe(path.join(workDir, "temp", "lens-extensions"));
  });

  describe("unpacking", () => {
    it("puts the content of the single top folder into the build directory", async () => {
      const tarball = await tarballOf({ "package.json": manifest, "dist/main.js": "main" });

      expect(await unpackExtensionTarball({ tarball, destination: buildDirectory })).toEqual({
        callWasSuccessful: true,
      });
      expect(await fse.readJson(path.join(buildDirectory, "package.json"))).toEqual(manifest);
      expect(await fse.readFile(path.join(buildDirectory, "dist", "main.js"), "utf-8")).toBe("main");
    });

    it("puts the files of a tarball without a top folder into the build directory", async () => {
      const tarball = await tarballOf({ "package.json": manifest, "main.js": "main" }, { topFolder: false });

      await unpackExtensionTarball({ tarball, destination: buildDirectory });

      expect((await fse.readdir(buildDirectory)).sort()).toEqual(["main.js", "package.json"]);
    });

    it("replaces what the build directory held", async () => {
      await fse.outputFile(path.join(buildDirectory, "stale.js"), "stale");

      const tarball = await tarballOf({ "package.json": manifest });

      await unpackExtensionTarball({ tarball, destination: buildDirectory });

      expect(await fse.readdir(buildDirectory)).toEqual(["package.json"]);
    });

    it("leaves neither the unpacking directory nor the tarball behind", async () => {
      const tarball = await tarballOf({ "package.json": manifest });

      await unpackExtensionTarball({ tarball, destination: buildDirectory });

      expect(await fse.readdir(downloads)).toEqual([]);
    });

    it("reports the error of tar for a broken archive, as the installer showed it before", async () => {
      const tarball = path.join(downloads, "my-extension.tgz");

      await fse.outputFile(tarball, "not really a tarball");

      const expected = await extract({ file: tarball, cwd: workDir }).then(
        () => undefined,
        (error: Error) => error.message,
      );
      const result = await unpackExtensionTarball({ tarball, destination: buildDirectory });

      expect(expected).toBeTruthy();
      expect(result).toEqual({ callWasSuccessful: false, error: expected });
      expect(await fse.pathExists(buildDirectory)).toBe(false);
      expect(await fse.readdir(downloads)).toEqual([]);
    });

    it("refuses a tarball outside the downloads directory, and touches nothing", async () => {
      const tarball = path.join(workDir, "elsewhere.tgz");

      await fse.copy(await tarballOf({ "package.json": manifest }), tarball);

      expect(await unpackExtensionTarball({ tarball, destination: buildDirectory })).toEqual({
        callWasSuccessful: false,
        error: `${tarball} is not a downloaded extension`,
      });
      expect(await fse.pathExists(buildDirectory)).toBe(false);
      expect(await fse.pathExists(tarball)).toBe(true);
    });

    it("refuses a destination that is not a build directory under the extensions root, and touches nothing", async () => {
      const tarball = await tarballOf({ "package.json": manifest });
      const destination = path.join(workDir, "elsewhere", "my-extension", "0.1.0-0123abcd");

      expect(await unpackExtensionTarball({ tarball, destination })).toEqual({
        callWasSuccessful: false,
        error: `${destination} is not a build directory of an extension`,
      });
      expect(await fse.pathExists(path.join(workDir, "elsewhere"))).toBe(false);
      expect(await fse.pathExists(tarball)).toBe(true);
    });

    it("refuses a directory in the downloads directory", async () => {
      const tarball = path.join(downloads, "a-directory");

      await fse.ensureDir(tarball);

      expect(await unpackExtensionTarball({ tarball, destination: buildDirectory })).toEqual({
        callWasSuccessful: false,
        error: `${tarball} is not a file`,
      });
      expect(await fse.pathExists(tarball)).toBe(true);
    });
  });

  describe("staging", () => {
    // The bytes of a tarball made outside the downloads directory, as the
    // renderer holds them after a download or a read.
    const bytesOf = async (files: Record<string, unknown>, options: { topFolder?: boolean } = {}) =>
      new Uint8Array(await fse.readFile(await tarballOf(files, { ...options, directory: path.join(workDir, "made") })));

    it("writes the tarball into the downloads directory under its file name, and reads its manifest", async () => {
      const data = await bytesOf({ "package.json": manifest });

      expect(await stageExtensionTarball({ fileName: "my-extension-0.1.0.tgz", data })).toEqual({
        callWasSuccessful: true,
        response: {
          tarball: path.join(downloads, "my-extension-0.1.0.tgz"),
          manifest: expect.objectContaining(manifest),
        },
      });
      expect(new Uint8Array(await fse.readFile(path.join(downloads, "my-extension-0.1.0.tgz")))).toEqual(data);
    });

    it("stages a tarball that unpacking then takes", async () => {
      const staged = await stageExtensionTarball({
        fileName: "my-extension-0.1.0.tgz",
        data: await bytesOf({ "package.json": manifest, "dist/main.js": "main" }),
      });

      expect(staged.callWasSuccessful).toBe(true);
      expect(
        await unpackExtensionTarball({
          tarball: staged.callWasSuccessful ? staged.response.tarball : "",
          destination: buildDirectory,
        }),
      ).toEqual({ callWasSuccessful: true });
      expect(await fse.readFile(path.join(buildDirectory, "dist", "main.js"), "utf-8")).toBe("main");
      expect(await fse.readdir(downloads)).toEqual([]);
    });

    it("reads the manifest of a tarball without a top folder", async () => {
      const data = await bytesOf({ "package.json": manifest, "main.js": "main" }, { topFolder: false });

      expect(await stageExtensionTarball({ fileName: "my-extension.tgz", data })).toMatchObject({
        callWasSuccessful: true,
        response: { manifest: expect.objectContaining(manifest) },
      });
    });

    it("replaces a tarball staged before under the same name", async () => {
      await fse.outputFile(path.join(downloads, "my-extension.tgz"), "stale");

      const data = await bytesOf({ "package.json": manifest });

      expect((await stageExtensionTarball({ fileName: "my-extension.tgz", data })).callWasSuccessful).toBe(true);
      expect(new Uint8Array(await fse.readFile(path.join(downloads, "my-extension.tgz")))).toEqual(data);
    });

    it("reports a tarball without a manifest, and removes it", async () => {
      const data = await bytesOf({ "main.js": "main" });

      expect(await stageExtensionTarball({ fileName: "my-extension.tgz", data })).toEqual({
        callWasSuccessful: false,
        error: "invalid extension bundle, package.json not found",
      });
      expect(await fse.readdir(downloads)).toEqual([]);
    });

    it("reports the first check of the manifest that fails", async () => {
      const data = await bytesOf({ "package.json": { ...manifest, version: undefined } });

      expect(await stageExtensionTarball({ fileName: "my-extension.tgz", data })).toEqual({
        callWasSuccessful: false,
        error: 'package.json must specify "version"',
      });
    });

    it("reports the error of tar for bytes that are not an archive, and removes them", async () => {
      const result = await stageExtensionTarball({
        fileName: "my-extension.tgz",
        data: new TextEncoder().encode("not really a tarball"),
      });

      expect(result).toEqual({ callWasSuccessful: false, error: expect.any(String) });
      expect(await fse.readdir(downloads)).toEqual([]);
    });

    it.each([
      ["an empty name", ""],
      ["the current directory", "."],
      ["the parent directory", ".."],
      ["a name with a directory", "nested/my-extension.tgz"],
      ["a name that climbs out", "../my-extension.tgz"],
      ["a name with a Windows separator", "..\\my-extension.tgz"],
      ["an absolute path", path.resolve("/tmp/my-extension.tgz")],
    ])("refuses %s, and writes nothing", async (_name, fileName) => {
      const data = await bytesOf({ "package.json": manifest });

      expect(await stageExtensionTarball({ fileName, data })).toEqual({
        callWasSuccessful: false,
        error: `${fileName} is not a file name`,
      });
      expect(await fse.pathExists(downloads)).toBe(false);
      expect((await fse.readdir(workDir)).sort()).toEqual(["made", "source"]);
    });

    it.each([
      ["no object", "my-extension.tgz"],
      ["a request without bytes", { fileName: "my-extension.tgz" }],
      ["bytes that are a string", { fileName: "my-extension.tgz", data: "not bytes" }],
      ["a file name that is not a string", { fileName: 1, data: new Uint8Array() }],
    ])("refuses %s", async (_name, request) => {
      expect(await stageExtensionTarball(request as never)).toEqual({
        callWasSuccessful: false,
        error: "The request is not a file name and the bytes of a tarball.",
      });
    });
  });
});
