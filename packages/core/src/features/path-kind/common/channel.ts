/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

/**
 * What is at a path, following symbolic links. `missing` is a path where
 * nothing is.
 */
export type PathKind = "file" | "directory" | "fifo" | "socket" | "block-device" | "character-device" | "missing";

export type PathKindAnswer =
  | { kind: PathKind }
  | {
      /**
       * Why main could not tell what is at the path, such as a directory of
       * its prefix that may not be searched.
       */
      error: string;
      /**
       * The `code` of the system error, such as `EACCES` or `ENOTDIR`, when
       * there is one.
       */
      code?: string;
    };

/**
 * Asks main what is at one path. It answers about that path and does nothing
 * else. A relative path resolves against the working directory of main.
 */
export const pathKindChannel = getRequestChannel<string, PathKindAnswer>("path-kind");

/**
 * Whether something is at the path, as `pathExists` of `fs-extra` answers:
 * a path main cannot look at does not exist either.
 */
export const isExistingPath = (answer: PathKindAnswer): answer is { kind: Exclude<PathKind, "missing"> } =>
  "kind" in answer && answer.kind !== "missing";
