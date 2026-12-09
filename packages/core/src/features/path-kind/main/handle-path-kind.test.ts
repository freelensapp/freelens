/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it } from "vitest";
import ensureDirInjectable from "../../../common/fs/ensure-dir.injectable";
import statInjectable from "../../../common/fs/stat.injectable";
import writeFileInjectable from "../../../common/fs/write-file.injectable";
import { getDiForUnitTesting } from "../../../main/getDiForUnitTesting";
import { isExistingPath } from "../common/channel";
import handlePathKindInjectable from "./handle-path-kind.injectable";
import type { Stats } from "node:fs";

import type { DiContainer } from "@ogre-tools/injectable";

import type { PathKindAnswer } from "../common/channel";

const statsOf = (type: "file" | "directory" | "fifo" | "socket" | "block-device" | "character-device" | "other") =>
  ({
    isFile: () => type === "file",
    isDirectory: () => type === "directory",
    isFIFO: () => type === "fifo",
    isSocket: () => type === "socket",
    isBlockDevice: () => type === "block-device",
    isCharacterDevice: () => type === "character-device",
  }) as Stats;

const errnoError = (code: string, message: string) => Object.assign(new Error(message), { code });

describe("the channel listener that answers what is at a path", () => {
  let di: DiContainer;

  const request = (path: unknown) => di.inject(handlePathKindInjectable).handler(path as string);

  beforeEach(() => {
    di = getDiForUnitTesting();
  });

  describe("on the file system", () => {
    beforeEach(async () => {
      await di.inject(ensureDirInjectable)("/some/directory");
      await di.inject(writeFileInjectable)("/some/directory/some-file", "some-content");
    });

    it("answers that a directory is a directory", async () => {
      expect(await request("/some/directory")).toEqual({ kind: "directory" });
    });

    it("answers that a file is a file", async () => {
      expect(await request("/some/directory/some-file")).toEqual({ kind: "file" });
    });

    it("answers that a path where nothing is is missing", async () => {
      expect(await request("/some/directory/nothing")).toEqual({ kind: "missing" });
    });

    it("answers with the error and its code when a prefix of the path is a file", async () => {
      const answer = await request("/some/directory/some-file/below");

      expect(answer).toEqual({ error: expect.any(String), code: "ENOTDIR" });
    });
  });

  it.each(["fifo", "socket", "block-device", "character-device"] as const)("answers that a %s is one", async (type) => {
    di.override(statInjectable, () => async () => statsOf(type));

    expect(await request("/some/path")).toEqual({ kind: type });
  });

  it("asks about the path it was given, and nothing else", async () => {
    const paths: string[] = [];

    di.override(statInjectable, () => async (path: string) => {
      paths.push(path);

      return statsOf("file");
    });

    await request("/some/path");

    expect(paths).toEqual(["/some/path"]);
  });

  it("answers with an error for a file type it does not know", async () => {
    di.override(statInjectable, () => async () => statsOf("other"));

    expect(await request("/some/path")).toEqual({ error: "The path is of an unknown file type." });
  });

  it("answers with the message and the code of a system error", async () => {
    di.override(statInjectable, () => async () => {
      throw errnoError("EACCES", "EACCES: permission denied, stat '/some/path'");
    });

    expect(await request("/some/path")).toEqual({
      error: "EACCES: permission denied, stat '/some/path'",
      code: "EACCES",
    });
  });

  it("answers with the text of an error that is not a system error", async () => {
    di.override(statInjectable, () => async () => {
      throw "some-failure";
    });

    expect(await request("/some/path")).toEqual({ error: "some-failure" });
  });

  it("refuses a path that is not a string without looking at the file system", async () => {
    let called = false;

    di.override(statInjectable, () => async () => {
      called = true;

      return statsOf("file");
    });

    expect(await request({ path: "/some/path" })).toEqual({ error: "The path is not a string." });
    expect(called).toBe(false);
  });
});

describe("isExistingPath", () => {
  it.each<[PathKindAnswer, boolean]>([
    [{ kind: "file" }, true],
    [{ kind: "directory" }, true],
    [{ kind: "fifo" }, true],
    [{ kind: "missing" }, false],
    [{ error: "EACCES: permission denied", code: "EACCES" }, false],
  ])("answers for %j that it is %s", (answer, expected) => {
    expect(isExistingPath(answer)).toBe(expected);
  });
});
