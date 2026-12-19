/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import requestPathKindInjectable from "../../../features/path-kind/renderer/request-path-kind.injectable";

import type { AsyncResult } from "@freelensapp/utilities";

import type { PathKind } from "../../../features/path-kind/common/channel";

export type ValidateDirectory = (path: string) => AsyncResult<undefined>;

const userReadableFileTypes: Record<Exclude<PathKind, "directory" | "missing">, string> = {
  file: "a file",
  fifo: "a pipe",
  socket: "a socket",
  "block-device": "a block device",
  "character-device": "a character device",
};

const humanReadableErrors: Record<string, string> = {
  ENOENT: "the provided path does not exist.",
  EACCES: "search permissions is denied for one of the directories in the prefix of the provided path.",
  ELOOP:
    "the provided path is a sym-link which points to a chain of sym-links that is too long to resolve. Perhaps it is cyclic.",
  ENAMETOOLONG: "the pathname is too long to be used.",
  ENOTDIR: "a prefix of the provided path is not a directory.",
};

const validateDirectoryInjectable = getInjectable({
  id: "validate-directory",

  instantiate: (di): ValidateDirectory => {
    const requestPathKind = di.inject(requestPathKindInjectable);

    return async (path) => {
      let answer;

      try {
        answer = await requestPathKind(path);
      } catch {
        return { callWasSuccessful: false, error: "of an unknown error, please try again." };
      }

      if ("error" in answer) {
        return {
          callWasSuccessful: false,
          error: (answer.code && humanReadableErrors[answer.code]) || `of an error: ${answer.error}`,
        };
      }

      if (answer.kind === "directory") {
        return { callWasSuccessful: true, response: undefined };
      }

      if (answer.kind === "missing") {
        return { callWasSuccessful: false, error: humanReadableErrors.ENOENT };
      }

      return {
        callWasSuccessful: false,
        error: `the provided path is ${userReadableFileTypes[answer.kind]} and not a directory.`,
      };
    };
  },
});

export default validateDirectoryInjectable;
