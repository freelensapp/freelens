/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import directoryForTempInjectable from "../../../../common/app-paths/directory-for-temp/directory-for-temp.injectable";
import joinPathsInjectable from "../../../../common/path/join-paths.injectable";

/**
 * The directory the installer writes a downloaded tarball into before it is
 * validated and unpacked.
 *
 * It is taken from the app paths, which the renderer gets from main, rather
 * than from `os.tmpdir()` of each process: main replaces its environment with
 * the one of the user's shell, so its `TMPDIR` may differ from the renderer's,
 * and main accepts a tarball only from this directory.
 */
const extensionDownloadsDirectoryInjectable = getInjectable({
  id: "extension-downloads-directory",
  instantiate: (di) => {
    const joinPaths = di.inject(joinPathsInjectable);
    const directoryForTemp = di.inject(directoryForTempInjectable);

    return joinPaths(directoryForTemp, "lens-extensions");
  },
});

export default extensionDownloadsDirectoryInjectable;
