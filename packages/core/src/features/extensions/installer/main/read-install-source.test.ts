/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import net from "node:net";
import os from "node:os";
import path from "node:path";
import { isUint8Array } from "node:util/types";
import fse from "fs-extra";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import readExtensionDirectoryManifestInjectable from "./read-directory-manifest.injectable";
import readExtensionFileInjectable from "./read-extension-file.injectable";

import type { ReadExtensionDirectoryManifest } from "./read-directory-manifest.injectable";
import type { ReadExtensionFile } from "./read-extension-file.injectable";

const manifest = { name: "my-extension", version: "0.1.0", main: "dist/main.js", engines: { freelens: "^2.0.0" } };
const tarballBytes = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff]);
const digest = "0".repeat(64);

describe("reading what the user installs from, in main", () => {
  let workDir: string;
  let readExtensionFile: ReadExtensionFile;
  let readExtensionDirectoryManifest: ReadExtensionDirectoryManifest;

  beforeEach(async () => {
    workDir = await fse.mkdtemp(path.join(os.tmpdir(), "freelens-read-install-source-"));

    const di = getDiForUnitTesting();

    readExtensionFile = di.inject(readExtensionFileInjectable);
    readExtensionDirectoryManifest = di.inject(readExtensionDirectoryManifestInjectable);
  });

  afterEach(async () => {
    await fse.remove(workDir);
  });

  describe("a file", () => {
    let tarball: string;

    beforeEach(async () => {
      tarball = path.join(workDir, "my-extension-0.1.0.tgz");
      await fse.writeFile(tarball, tarballBytes);
    });

    it("answers with the bytes of the tarball, and no sidecar when there is none", async () => {
      const result = await readExtensionFile(tarball);

      expect(result).toEqual({ callWasSuccessful: true, response: { data: expect.anything() } });
      expect(result.callWasSuccessful && isUint8Array(result.response.data)).toBe(true);
      expect(result.callWasSuccessful && Array.from(result.response.data)).toEqual(Array.from(tarballBytes));
    });

    it("answers with the contents of the .sha256 sidecar beside it", async () => {
      await fse.writeFile(`${tarball}.sha256`, `${digest}  my-extension-0.1.0.tgz\n`);

      expect(await readExtensionFile(tarball)).toMatchObject({
        callWasSuccessful: true,
        response: { sidecar: { contents: `${digest}  my-extension-0.1.0.tgz\n` } },
      });
    });

    it("answers with why a sidecar that is there cannot be read, and the bytes of the tarball", async () => {
      await fse.ensureDir(`${tarball}.sha256`);

      expect(await readExtensionFile(tarball)).toEqual({
        callWasSuccessful: true,
        response: { data: expect.anything(), sidecar: { error: `${tarball}.sha256 is not a file` } },
      });
    });

    it("reports the error of reading a missing file, as the installer showed it before", async () => {
      const missing = path.join(workDir, "missing.tgz");
      const expected = await fse.readFile(missing).then(
        () => undefined,
        (error: Error) => error.message,
      );

      expect(expected).toMatch(/^ENOENT/);
      expect(await readExtensionFile(missing)).toEqual({ callWasSuccessful: false, error: expected });
    });

    it("refuses a directory", async () => {
      expect(await readExtensionFile(workDir)).toEqual({ callWasSuccessful: false, error: `${workDir} is not a file` });
    });

    // A named pipe would block the read until something writes to it; a
    // socket, which Node can make without a binary, is refused by the same
    // check of what is at the path.
    it.skipIf(process.platform === "win32")("refuses what is not a regular file before opening it", async () => {
      const socketPath = path.join(workDir, "a-socket.tgz");
      const server = net.createServer();

      await new Promise<void>((resolve) => server.listen(socketPath, resolve));

      try {
        expect(await readExtensionFile(socketPath)).toEqual({
          callWasSuccessful: false,
          error: `${socketPath} is not a file`,
        });
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it("refuses a path that is not a string", async () => {
      expect(await readExtensionFile({ path: tarball } as never)).toEqual({
        callWasSuccessful: false,
        error: "The path is not a string.",
      });
    });
  });

  describe("a directory", () => {
    it("answers with the validated manifest", async () => {
      await fse.writeJson(path.join(workDir, "package.json"), manifest);

      expect(await readExtensionDirectoryManifest(workDir)).toEqual({
        callWasSuccessful: true,
        response: manifest,
      });
    });

    it("reports a directory without package.json with the error of reading it", async () => {
      const result = await readExtensionDirectoryManifest(workDir);

      expect(result).toEqual({ callWasSuccessful: false, error: expect.stringMatching(/^ENOENT/) });
    });

    it("reports a package.json that is not JSON with the error of parsing it, as fs-extra gives it", async () => {
      const manifestPath = path.join(workDir, "package.json");

      await fse.writeFile(manifestPath, "{ not json");

      const expected = await fse.readJson(manifestPath).then(
        () => undefined,
        (error: Error) => error.message,
      );

      expect(expected).toContain(manifestPath);
      expect(await readExtensionDirectoryManifest(workDir)).toEqual({ callWasSuccessful: false, error: expected });
    });

    it.each([
      ["no name", { ...manifest, name: undefined }, 'package.json must specify "name"'],
      ["no version", { ...manifest, version: "" }, 'package.json must specify "version"'],
      ["no entry point", { ...manifest, main: undefined }, 'package.json must specify "main" and/or "renderer" field'],
      ["no engine", { ...manifest, engines: {} }, 'package.json must specify "freelens" in "engines" field'],
      ["no object", "a string", "package.json is not an object"],
    ])("reports a manifest with %s", async (_name, contents, error) => {
      await fse.writeJson(path.join(workDir, "package.json"), contents);

      expect(await readExtensionDirectoryManifest(workDir)).toEqual({ callWasSuccessful: false, error });
    });

    it("refuses a path that is not a string", async () => {
      expect(await readExtensionDirectoryManifest(1 as never)).toEqual({
        callWasSuccessful: false,
        error: "The path is not a string.",
      });
    });
  });
});
