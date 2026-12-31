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
import handleUploadFilesInjectable from "./handle-upload-files.injectable";

const bytesOf = (text: string) => new TextEncoder().encode(text);

describe("the channel listener that writes the files a file picker uploads", () => {
  let workDir: string;
  let uploadDir: string;
  let request: (request: unknown) => Promise<unknown>;

  const listWorkDir = async () => (await fse.readdir(workDir)).sort();

  beforeEach(async () => {
    workDir = await fse.mkdtemp(path.join(os.tmpdir(), "freelens-upload-files-"));
    uploadDir = path.join(workDir, "uploads");
    await fse.ensureDir(uploadDir);

    const { handler } = getDiForUnitTesting().inject(handleUploadFilesInjectable);

    request = async (body) => handler(body as never);
  });

  afterEach(async () => {
    await fse.remove(workDir);
  });

  it("writes every file into the directory, and answers with the paths in the order of the files", async () => {
    const result = await request({
      directory: uploadDir,
      files: [
        { name: "b.txt", data: bytesOf("bee") },
        { name: "a.txt", data: bytesOf("ay") },
      ],
    });

    expect(result).toEqual({
      callWasSuccessful: true,
      response: [path.join(uploadDir, "b.txt"), path.join(uploadDir, "a.txt")],
    });
    expect(await fse.readFile(path.join(uploadDir, "b.txt"), "utf-8")).toBe("bee");
    expect(await fse.readFile(path.join(uploadDir, "a.txt"), "utf-8")).toBe("ay");
  });

  it("writes the bytes as they are", async () => {
    const data = new Uint8Array([0, 1, 254, 255]);

    await request({ directory: uploadDir, files: [{ name: "binary", data }] });

    expect(Array.from(await fse.readFile(path.join(uploadDir, "binary")))).toEqual([0, 1, 254, 255]);
  });

  it("accepts a Buffer, which is a Uint8Array", async () => {
    expect(
      await request({ directory: uploadDir, files: [{ name: "a.txt", data: Buffer.from("from a buffer") }] }),
    ).toEqual({ callWasSuccessful: true, response: [path.join(uploadDir, "a.txt")] });
    expect(await fse.readFile(path.join(uploadDir, "a.txt"), "utf-8")).toBe("from a buffer");
  });

  it("replaces all of what a regular file of the same name held", async () => {
    await fse.writeFile(path.join(uploadDir, "a.txt"), "a longer text than the new one");

    await request({ directory: uploadDir, files: [{ name: "a.txt", data: bytesOf("short") }] });

    expect(await fse.readFile(path.join(uploadDir, "a.txt"), "utf-8")).toBe("short");
  });

  it("answers with no paths for no files", async () => {
    expect(await request({ directory: uploadDir, files: [] })).toEqual({ callWasSuccessful: true, response: [] });
  });

  it("refuses to write over a directory of the same name", async () => {
    await fse.ensureDir(path.join(uploadDir, "a.txt"));

    expect(await request({ directory: uploadDir, files: [{ name: "a.txt", data: bytesOf("a") }] })).toEqual({
      callWasSuccessful: false,
      error: `${path.join(uploadDir, "a.txt")} is not a regular file`,
    });
  });

  // Writing to a named pipe would wait for a reader: without the check, this
  // test would not end.
  it.skipIf(!canMakeNamedPipe)("refuses to write into a named pipe of the same name", async () => {
    makeNamedPipe(path.join(uploadDir, "pipe"));

    expect(await request({ directory: uploadDir, files: [{ name: "pipe", data: bytesOf("a") }] })).toEqual({
      callWasSuccessful: false,
      error: `${path.join(uploadDir, "pipe")} is not a regular file`,
    });
  });

  it("refuses a directory that does not exist, and creates nothing", async () => {
    const missing = path.join(workDir, "missing");

    expect(await request({ directory: missing, files: [{ name: "a.txt", data: bytesOf("a") }] })).toEqual({
      callWasSuccessful: false,
      error: expect.stringContaining("ENOENT"),
    });
    expect(await listWorkDir()).toEqual(["uploads"]);
  });

  it("refuses a directory that is a file", async () => {
    const file = path.join(workDir, "a-file");

    await fse.writeFile(file, "");

    expect(await request({ directory: file, files: [{ name: "a.txt", data: bytesOf("a") }] })).toEqual({
      callWasSuccessful: false,
      error: `${file} is not a directory`,
    });
  });

  it("refuses a relative directory", async () => {
    expect(await request({ directory: "uploads", files: [{ name: "a.txt", data: bytesOf("a") }] })).toEqual({
      callWasSuccessful: false,
      error: "uploads is not an absolute path",
    });
  });

  it.each([
    ["empty", ""],
    [".", "."],
    ["..", ".."],
    ["a path", "nested/a.txt"],
    ["a path that climbs out", "../a.txt"],
    ["a path with backslashes", "..\\a.txt"],
    ["an absolute path", "/tmp/a.txt"],
    ["a name with a NUL", "a\0.txt"],
  ])("refuses a file name that is %s, and writes none of the files", async (_, name) => {
    expect(
      await request({
        directory: uploadDir,
        files: [
          { name: "first.txt", data: bytesOf("first") },
          { name, data: bytesOf("a") },
        ],
      }),
    ).toEqual({ callWasSuccessful: false, error: `${JSON.stringify(name)} is not a file name` });
    expect(await fse.readdir(uploadDir)).toEqual([]);
    expect(await listWorkDir()).toEqual(["uploads"]);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "/some-directory"],
    ["without a directory", { files: [] }],
    ["with a directory that is not a string", { directory: 42, files: [] }],
    ["without files", { directory: "/some-directory" }],
    ["with files that are not an array", { directory: "/some-directory", files: { name: "a", data: bytesOf("a") } }],
    ["with a file that is not an object", { directory: "/some-directory", files: ["a"] }],
    [
      "with a file name that is not a string",
      { directory: "/some-directory", files: [{ name: 1, data: bytesOf("a") }] },
    ],
    ["with data that is a string", { directory: "/some-directory", files: [{ name: "a", data: "a" }] }],
    ["with data that is an array", { directory: "/some-directory", files: [{ name: "a", data: [97] }] }],
    [
      "with data that is an ArrayBuffer",
      { directory: "/some-directory", files: [{ name: "a", data: new ArrayBuffer(1) }] },
    ],
    [
      "with data that is a Uint16Array",
      { directory: "/some-directory", files: [{ name: "a", data: new Uint16Array(1) }] },
    ],
  ])("refuses a request %s", async (_, body) => {
    expect(await request(body)).toEqual({
      callWasSuccessful: false,
      error: "The request is not a directory and the names and bytes of files.",
    });
  });
});
