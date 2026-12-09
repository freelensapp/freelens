/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { isErrnoException } from "@freelensapp/utilities";
import statInjectable from "../../../common/fs/stat.injectable";
import { pathKindChannel } from "../common/channel";
import type { Stats } from "node:fs";

import type { PathKind, PathKindAnswer } from "../common/channel";

const kindOf = (stats: Stats): PathKind | undefined => {
  if (stats.isFile()) {
    return "file";
  }

  if (stats.isDirectory()) {
    return "directory";
  }

  if (stats.isFIFO()) {
    return "fifo";
  }

  if (stats.isSocket()) {
    return "socket";
  }

  if (stats.isBlockDevice()) {
    return "block-device";
  }

  if (stats.isCharacterDevice()) {
    return "character-device";
  }

  return undefined;
};

const handlePathKindInjectable = getRequestChannelListenerInjectable({
  id: "handle-path-kind",
  channel: pathKindChannel,
  getHandler: (di) => {
    const stat = di.inject(statInjectable);

    return async (path): Promise<PathKindAnswer> => {
      if (typeof path !== "string") {
        return { error: "The path is not a string." };
      }

      try {
        // stat follows symbolic links, so a link answers with what it points to
        const kind = kindOf(await stat(path));

        return kind ? { kind } : { error: "The path is of an unknown file type." };
      } catch (error) {
        if (!isErrnoException(error)) {
          return { error: String(error) };
        }

        if (error.code === "ENOENT") {
          return { kind: "missing" };
        }

        // The error travels as a value: a rejected request would prefix its
        // message with Electron's own text.
        return { error: error.message, code: error.code };
      }
    };
  },
});

export default handlePathKindInjectable;
