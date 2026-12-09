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
import extensionDownloadsDirectoryInjectable from "../common/extension-downloads-directory.injectable";
import extensionsRootInjectable from "../common/extensions-root.injectable";
import readExtensionTarballManifestInjectable from "./read-tarball-manifest.injectable";
import unpackExtensionTarballInjectable from "./unpack-tarball.injectable";

import type { ReadExtensionTarballManifest } from "./read-tarball-manifest.injectable";
import type { UnpackExtensionTarball } from "./unpack-tarball.injectable";

const manifest = { name: "my-extension", version: "0.1.0", main: "dist/main.js", engines: { freelens: "^2.0.0" } };

describe("unpacking an extension tarball in main", () => {
  let workDir: string;
  let downloads: string;
  let extensionsRoot: string;
  let buildDirectory: string;
  let unpackExtensionTarball: UnpackExtensionTarball;
  let readExtensionTarballManifest: ReadExtensionTarballManifest;

  // A tarball in the downloads directory, of the files given, all below
  // `package/` as `npm pack` makes it unless `topFolder` is false.
  const tarballOf = async (files: Record<string, unknown>, { topFolder = true, name = "my-extension.tgz" } = {}) => {
    const source = path.join(workDir, "source");
    const base = topFolder ? path.join(source, "package") : source;

    await fse.remove(source);

    for (const [file, content] of Object.entries(files)) {
      await fse.outputFile(path.join(base, file), typeof content === "string" ? content : JSON.stringify(content));
    }

    const tarball = path.join(downloads, name);

    await fse.ensureDir(downloads);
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
    readExtensionTarballManifest = di.inject(readExtensionTarballManifestInjectable);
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

    it("leaves no unpacking directory behind, and the tarball for the installer to remove", async () => {
      const tarball = await tarballOf({ "package.json": manifest });

      await unpackExtensionTarball({ tarball, destination: buildDirectory });

      expect(await fse.readdir(downloads)).toEqual(["my-extension.tgz"]);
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
      expect(await fse.readdir(downloads)).toEqual(["my-extension.tgz"]);
    });

    it("refuses a tarball outside the downloads directory, and touches nothing", async () => {
      const tarball = path.join(workDir, "elsewhere.tgz");

      await fse.copy(await tarballOf({ "package.json": manifest }), tarball);

      expect(await unpackExtensionTarball({ tarball, destination: buildDirectory })).toEqual({
        callWasSuccessful: false,
        error: `${tarball} is not a downloaded extension`,
      });
      expect(await fse.pathExists(buildDirectory)).toBe(false);
    });

    it("refuses a destination that is not a build directory under the extensions root, and touches nothing", async () => {
      const tarball = await tarballOf({ "package.json": manifest });
      const destination = path.join(workDir, "elsewhere", "my-extension", "0.1.0-0123abcd");

      expect(await unpackExtensionTarball({ tarball, destination })).toEqual({
        callWasSuccessful: false,
        error: `${destination} is not a build directory of an extension`,
      });
      expect(await fse.pathExists(path.join(workDir, "elsewhere"))).toBe(false);
    });

    it("refuses a directory in the downloads directory", async () => {
      const tarball = path.join(downloads, "a-directory");

      await fse.ensureDir(tarball);

      expect(await unpackExtensionTarball({ tarball, destination: buildDirectory })).toEqual({
        callWasSuccessful: false,
        error: `${tarball} is not a file`,
      });
    });
  });

  describe("reading the manifest", () => {
    it("reads the manifest of a downloaded tarball", async () => {
      const tarball = await tarballOf({ "package.json": manifest });

      expect(await readExtensionTarballManifest(tarball)).toEqual({
        callWasSuccessful: true,
        response: expect.objectContaining(manifest),
      });
    });

    it("reports a tarball without a manifest", async () => {
      const tarball = await tarballOf({ "main.js": "main" });

      expect(await readExtensionTarballManifest(tarball)).toEqual({
        callWasSuccessful: false,
        error: "invalid extension bundle, package.json not found",
      });
    });

    it("refuses a tarball outside the downloads directory", async () => {
      const tarball = path.join(workDir, "elsewhere.tgz");

      await fse.copy(await tarballOf({ "package.json": manifest }), tarball);

      expect(await readExtensionTarballManifest(tarball)).toEqual({
        callWasSuccessful: false,
        error: `${tarball} is not a downloaded extension`,
      });
    });
  });
});
