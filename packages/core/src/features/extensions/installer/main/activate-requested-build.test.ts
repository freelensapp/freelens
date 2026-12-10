/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import ensureDirInjectable from "../../../../common/fs/ensure-dir.injectable";
import pathExistsInjectable from "../../../../common/fs/path-exists.injectable";
import writeFileInjectable from "../../../../common/fs/write-file.injectable";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import extensionsRootInjectable from "../common/extensions-root.injectable";
import installedExtensionsStateInjectable from "../common/installed-extensions-state.injectable";
import activateRequestedBuildInjectable from "./activate-requested-build.injectable";

import type { PathExists } from "../../../../common/fs/path-exists.injectable";
import type { WriteFile } from "../../../../common/fs/write-file.injectable";
import type { InstalledExtensionEntry } from "../common/installed-extensions";
import type { ActivateRequestedBuild } from "./activate-requested-build.injectable";

const extensionsRoot = path.resolve("/data/extensions");
const workingCopy = path.resolve("/home/someone/src/my-extension");

const build = (version: string, digest: string): InstalledExtensionEntry => ({
  name: "my-extension",
  path: path.join(extensionsRoot, "my-extension", `${version}-${digest}`),
  version,
  digest,
  source: { kind: "registry", name: "my-extension", version },
  verified: true,
});

const inPlace = (directory: string): InstalledExtensionEntry => ({
  name: "my-extension",
  path: directory,
  source: { kind: "directory", path: directory },
  verified: false,
});

describe("activating a build the installer in the renderer asks for, in main", () => {
  let activateRequestedBuild: ActivateRequestedBuild;
  let installedExtensions: Map<string, InstalledExtensionEntry>;
  let pathExists: PathExists;
  let writeFile: WriteFile;

  beforeEach(async () => {
    const di = getDiForUnitTesting();

    di.override(extensionsRootInjectable, () => extensionsRoot);

    const ensureDir = di.inject(ensureDirInjectable);

    await ensureDir(build("1.0.0", "0f1e2d3c").path);
    await ensureDir(build("2.0.0", "abcdef01").path);
    await ensureDir(workingCopy);

    installedExtensions = di.inject(installedExtensionsStateInjectable);
    pathExists = di.inject(pathExistsInjectable);
    writeFile = di.inject(writeFileInjectable);
    activateRequestedBuild = di.inject(activateRequestedBuildInjectable);
  });

  describe("a build the installer unpacked", () => {
    it("records it as live", async () => {
      expect(await activateRequestedBuild(build("1.0.0", "0f1e2d3c"))).toEqual({ callWasSuccessful: true });
      expect(installedExtensions.get("my-extension")).toEqual(build("1.0.0", "0f1e2d3c"));
    });

    it("removes the build it replaces", async () => {
      await activateRequestedBuild(build("1.0.0", "0f1e2d3c"));

      expect(await activateRequestedBuild(build("2.0.0", "abcdef01"))).toEqual({ callWasSuccessful: true });
      expect(installedExtensions.get("my-extension")).toEqual(build("2.0.0", "abcdef01"));
      expect(await pathExists(build("1.0.0", "0f1e2d3c").path)).toBe(false);
      expect(await pathExists(build("2.0.0", "abcdef01").path)).toBe(true);
    });

    it("leaves a directory registered in place that it replaces where it is", async () => {
      await activateRequestedBuild(inPlace(workingCopy));

      expect(await activateRequestedBuild(build("1.0.0", "0f1e2d3c"))).toEqual({ callWasSuccessful: true });
      expect(installedExtensions.get("my-extension")?.path).toBe(build("1.0.0", "0f1e2d3c").path);
      expect(await pathExists(workingCopy)).toBe(true);
    });

    it("records the provenance and drops what is not part of an entry", async () => {
      await activateRequestedBuild({ ...build("1.0.0", "0f1e2d3c"), provenance: true, extra: "field" });

      expect(installedExtensions.get("my-extension")).toEqual({ ...build("1.0.0", "0f1e2d3c"), provenance: true });
    });
  });

  describe("a directory registered in place", () => {
    it("records it as live", async () => {
      expect(await activateRequestedBuild(inPlace(workingCopy))).toEqual({ callWasSuccessful: true });
      expect(installedExtensions.get("my-extension")).toEqual(inPlace(workingCopy));
    });

    it("removes the managed build it replaces", async () => {
      await activateRequestedBuild(build("1.0.0", "0f1e2d3c"));

      expect(await activateRequestedBuild(inPlace(workingCopy))).toEqual({ callWasSuccessful: true });
      expect(await pathExists(build("1.0.0", "0f1e2d3c").path)).toBe(false);
    });
  });

  describe("refuses, and records and removes nothing, for", () => {
    beforeEach(async () => {
      await activateRequestedBuild(build("1.0.0", "0f1e2d3c"));
    });

    const expectNothingChanged = async () => {
      expect(installedExtensions.get("my-extension")).toEqual(build("1.0.0", "0f1e2d3c"));
      expect(await pathExists(build("1.0.0", "0f1e2d3c").path)).toBe(true);
    };

    it.each([
      ["nothing", undefined],
      ["a string", build("2.0.0", "abcdef01").path],
      ["an entry without a name", { ...build("2.0.0", "abcdef01"), name: undefined }],
      ["an entry without verified", { ...build("2.0.0", "abcdef01"), verified: undefined }],
      ["an entry with a source of an unknown kind", { ...build("2.0.0", "abcdef01"), source: { kind: "elsewhere" } }],
    ])("%s", async (_name, request) => {
      expect(await activateRequestedBuild(request)).toEqual({
        callWasSuccessful: false,
        error: "The request is not an entry of an installed extension.",
      });
      await expectNothingChanged();
    });

    it.each([
      ["the extensions root", extensionsRoot],
      ["the directory of a name", path.join(extensionsRoot, "my-extension")],
      ["a directory that is not a version", path.join(extensionsRoot, "my-extension", "2.0.0")],
      ["a directory below a build", path.join(extensionsRoot, "my-extension", "2.0.0-abcdef01", "dist")],
      ["a path that is not resolved", [extensionsRoot, "other", "..", "my-extension", "2.0.0-abcdef01"].join(path.sep)],
      ["a relative path", path.join("my-extension", "2.0.0-abcdef01")],
      ["a directory elsewhere", path.resolve("/home/someone/my-extension/2.0.0-abcdef01")],
    ])("a build in %s", async (_name, buildPath) => {
      const request = { ...build("2.0.0", "abcdef01"), path: buildPath };

      expect(await activateRequestedBuild(request)).toEqual({
        callWasSuccessful: false,
        error: `${buildPath} is not a build directory of an extension`,
      });
      await expectNothingChanged();
    });

    it.each([
      ["another version", { version: "3.0.0" }],
      ["another digest", { digest: "deadbeef" }],
      ["no version", { version: undefined }],
      ["no digest", { digest: undefined }],
    ])("a build directory whose name is not made of the entry, with %s", async (_name, change) => {
      const request = { ...build("2.0.0", "abcdef01"), ...change };

      expect(await activateRequestedBuild(request)).toEqual({
        callWasSuccessful: false,
        error: expect.stringMatching(/ is not the build directory of my-extension/),
      });
      await expectNothingChanged();
    });

    it("the build of another extension, recorded under the name of this one", async () => {
      const otherBuild = path.join(extensionsRoot, "other-extension", "1.0.0-11111111");
      const request = { ...build("1.0.0", "11111111"), path: otherBuild };

      expect(await activateRequestedBuild(request)).toEqual({
        callWasSuccessful: false,
        error: `${otherBuild} is not the build directory of my-extension 1.0.0`,
      });
      await expectNothingChanged();
    });

    it("the build of this extension, recorded under the name of another one", async () => {
      const request = { ...build("2.0.0", "abcdef01"), name: "other-extension" };

      expect(await activateRequestedBuild(request)).toEqual({
        callWasSuccessful: false,
        error: `${request.path} is not the build directory of other-extension 2.0.0`,
      });
      expect(installedExtensions.has("other-extension")).toBe(false);
      await expectNothingChanged();
    });

    it("a build without a source, which only discovery records", async () => {
      const { source: _source, ...request } = build("2.0.0", "abcdef01");

      expect(await activateRequestedBuild(request)).toEqual({
        callWasSuccessful: false,
        error: `${request.path} is not a build directory of an extension`,
      });
      await expectNothingChanged();
    });

    it("a directory in place that is not the one it is registered from", async () => {
      const request = { ...inPlace(workingCopy), source: { kind: "directory", path: "/somewhere/else" } };

      expect(await activateRequestedBuild(request)).toEqual({
        callWasSuccessful: false,
        error: `${workingCopy} is not the absolute path of the directory the extension is registered from`,
      });
      await expectNothingChanged();
    });

    it("a directory in place given by a relative path", async () => {
      expect(await activateRequestedBuild(inPlace("my-extension"))).toEqual({
        callWasSuccessful: false,
        error: "my-extension is not the absolute path of the directory the extension is registered from",
      });
      await expectNothingChanged();
    });

    it.each([
      ["a build", build("2.0.0", "abcdef01").path],
      ["the directory of a name", path.join(extensionsRoot, "my-extension")],
    ])("a directory in place which is %s in the extensions root", async (_name, directory) => {
      expect(await activateRequestedBuild(inPlace(directory))).toEqual({
        callWasSuccessful: false,
        error: `${directory} is in the extensions root, which holds only installed builds`,
      });
      await expectNothingChanged();
    });

    it("a build directory that does not exist", async () => {
      const result = await activateRequestedBuild(build("3.0.0", "12345678"));

      expect(result).toEqual({ callWasSuccessful: false, error: expect.stringContaining("ENOENT") });
      await expectNothingChanged();
    });

    it("a directory in place that is a file", async () => {
      const file = path.resolve("/home/someone/src/my-extension.tgz");

      await writeFile(file, "not a directory");

      expect(await activateRequestedBuild(inPlace(file))).toEqual({
        callWasSuccessful: false,
        error: `${file} is not a directory`,
      });
      await expectNothingChanged();
    });
  });
});
