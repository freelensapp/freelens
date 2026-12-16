/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import os from "node:os";
import path from "node:path";
import fse from "fs-extra";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import { canMakeNamedPipe, makeNamedPipe } from "../../../test-utils/named-pipe";
import handleReadFolderFilesInjectable from "./handle-read-folder-files.injectable";
import { listenOnUnixSocket } from "./test-utils/unix-socket";

describe("the channel listener that reads the files of a folder for the resource stack", () => {
  let workDir: string;
  let folder: string;
  let request: (folderPath: unknown) => Promise<unknown>;

  beforeEach(async () => {
    workDir = await fse.mkdtemp(path.join(os.tmpdir(), "freelens-read-folder-files-"));
    folder = path.join(workDir, "manifests");
    await fse.ensureDir(folder);

    const { handler } = getDiForUnitTesting().inject(handleReadFolderFilesInjectable);

    request = async (folderPath) => handler(folderPath as string);
  });

  afterEach(async () => {
    await fse.remove(workDir);
  });

  it("answers with the name and the text of every regular file, in the order the directory lists them", async () => {
    await fse.writeFile(path.join(folder, "b.yaml"), "kind: B\n");
    await fse.writeFile(path.join(folder, "a.yaml.hb"), "kind: {{kind}}\n");
    await fse.writeFile(path.join(folder, "empty.yaml"), "");

    const names = await fse.readdir(folder);

    expect(await request(folder)).toEqual({
      callWasSuccessful: true,
      response: names.map((name) => [
        name,
        { "b.yaml": "kind: B\n", "a.yaml.hb": "kind: {{kind}}\n", "empty.yaml": "" }[name],
      ]),
    });
  });

  it("reads the files as UTF-8", async () => {
    await fse.writeFile(path.join(folder, "a.yaml"), "name: żółw\n", "utf-8");

    expect(await request(folder)).toEqual({ callWasSuccessful: true, response: [["a.yaml", "name: żółw\n"]] });
  });

  it("answers with no files for an empty folder", async () => {
    expect(await request(folder)).toEqual({ callWasSuccessful: true, response: [] });
  });

  it("leaves out a directory in the folder, and does not read into it", async () => {
    await fse.writeFile(path.join(folder, "a.yaml"), "kind: A\n");
    await fse.ensureDir(path.join(folder, "nested"));
    await fse.writeFile(path.join(folder, "nested", "b.yaml"), "kind: B\n");

    expect(await request(folder)).toEqual({ callWasSuccessful: true, response: [["a.yaml", "kind: A\n"]] });
  });

  it.skipIf(process.platform === "win32")("reads a regular file a symbolic link in the folder points to", async () => {
    await fse.writeFile(path.join(workDir, "outside.yaml"), "kind: Outside\n");
    await fse.symlink(path.join(workDir, "outside.yaml"), path.join(folder, "linked.yaml"));

    expect(await request(folder)).toEqual({
      callWasSuccessful: true,
      response: [["linked.yaml", "kind: Outside\n"]],
    });
  });

  // Reading a named pipe would wait for a writer: without the check, this test
  // would not end.
  it.skipIf(!canMakeNamedPipe)("leaves out a named pipe in the folder without opening it", async () => {
    await fse.writeFile(path.join(folder, "a.yaml"), "kind: A\n");
    makeNamedPipe(path.join(folder, "pipe.yaml"));

    expect(await request(folder)).toEqual({ callWasSuccessful: true, response: [["a.yaml", "kind: A\n"]] });
  });

  // A runner may not let the test listen on a socket, so it is skipped there
  // rather than failed.
  it.skipIf(process.platform === "win32")("leaves out a socket in the folder", async ({ skip }) => {
    const server = await listenOnUnixSocket(path.join(folder, "socket.yaml")).catch((error: Error) =>
      skip(`cannot listen on a Unix domain socket here: ${error.message}`),
    );

    try {
      expect(await request(folder)).toEqual({ callWasSuccessful: true, response: [] });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.skipIf(process.platform === "win32")("fails on a symbolic link in the folder that points nowhere", async () => {
    await fse.symlink(path.join(workDir, "missing.yaml"), path.join(folder, "dangling.yaml"));

    expect(await request(folder)).toEqual({
      callWasSuccessful: false,
      error: expect.stringContaining("ENOENT"),
    });
  });

  it("refuses a folder that does not exist", async () => {
    expect(await request(path.join(workDir, "missing"))).toEqual({
      callWasSuccessful: false,
      error: expect.stringContaining("ENOENT"),
    });
  });

  it("refuses a folder that is a file", async () => {
    const file = path.join(workDir, "a-file");

    await fse.writeFile(file, "");

    expect(await request(file)).toEqual({
      callWasSuccessful: false,
      error: expect.stringContaining("ENOTDIR"),
    });
  });

  it("refuses a relative folder", async () => {
    expect(await request("manifests")).toEqual({
      callWasSuccessful: false,
      error: "manifests is not an absolute path",
    });
  });

  it.each([
    ["a number", 42],
    ["undefined", undefined],
    ["null", null],
    ["an array", ["/some-folder"]],
    ["an object", { path: "/some-folder" }],
  ])("refuses a folder that is %s", async (_, folderPath) => {
    expect(await request(folderPath)).toEqual({ callWasSuccessful: false, error: "The folder is not a string." });
  });
});
