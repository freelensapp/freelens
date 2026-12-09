/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { extract } from "tar";
import getDirnameOfPathInjectable from "../../common/path/get-dirname.injectable";

// The options of tar are a union of their own for each source of the archive; the callers set only
// the directory to extract into.
export interface ExtractTarOptions {
  cwd?: string;
}

export type ExtractTar = (filePath: string, opts?: ExtractTarOptions) => Promise<void>;

const extractTarInjectable = getInjectable({
  id: "extract-tar",
  instantiate: (di): ExtractTar => {
    const getDirnameOfPath = di.inject(getDirnameOfPathInjectable);

    return (filePath, opts = {}) =>
      extract({
        file: filePath,
        cwd: getDirnameOfPath(filePath),
        ...opts,
      });
  },
  causesSideEffects: true,
});

export default extractTarInjectable;
