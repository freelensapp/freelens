/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import requestPathKindInjectable from "../../../../features/path-kind/renderer/request-path-kind.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import validateDirectoryInjectable from "../validate-directory.injectable";

import type { Mock } from "vitest";

import type { ValidateDirectory } from "../validate-directory.injectable";

describe("validateDirectory", () => {
  let validateDirectory: ValidateDirectory;
  let requestPathKindMock: Mock;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    requestPathKindMock = vi.fn();
    di.override(requestPathKindInjectable, () => requestPathKindMock);

    validateDirectory = di.inject(validateDirectoryInjectable);
  });

  it("accepts a directory", async () => {
    requestPathKindMock.mockResolvedValue({ kind: "directory" });

    expect(await validateDirectory("/some/path")).toEqual({ callWasSuccessful: true, response: undefined });
    expect(requestPathKindMock).toHaveBeenCalledWith("/some/path");
  });

  it.each([
    ["file", "the provided path is a file and not a directory."],
    ["fifo", "the provided path is a pipe and not a directory."],
    ["socket", "the provided path is a socket and not a directory."],
    ["block-device", "the provided path is a block device and not a directory."],
    ["character-device", "the provided path is a character device and not a directory."],
    ["missing", "the provided path does not exist."],
  ])("refuses a %s", async (kind, error) => {
    requestPathKindMock.mockResolvedValue({ kind });

    expect(await validateDirectory("/some/path")).toEqual({ callWasSuccessful: false, error });
  });

  it.each([
    ["EACCES", "search permissions is denied for one of the directories in the prefix of the provided path."],
    ["ENOTDIR", "a prefix of the provided path is not a directory."],
    ["ENAMETOOLONG", "the pathname is too long to be used."],
  ])("refuses a path main cannot look at with %s", async (code, error) => {
    requestPathKindMock.mockResolvedValue({ error: `${code}: some message`, code });

    expect(await validateDirectory("/some/path")).toEqual({ callWasSuccessful: false, error });
  });

  it("names the error main gave when it has no message of its own for it", async () => {
    requestPathKindMock.mockResolvedValue({ error: "EPERM: operation not permitted", code: "EPERM" });

    expect(await validateDirectory("/some/path")).toEqual({
      callWasSuccessful: false,
      error: "of an error: EPERM: operation not permitted",
    });
  });

  it("asks to try again when the request fails", async () => {
    requestPathKindMock.mockRejectedValue(new Error("some-failure"));

    expect(await validateDirectory("/some/path")).toEqual({
      callWasSuccessful: false,
      error: "of an unknown error, please try again.",
    });
  });
});
