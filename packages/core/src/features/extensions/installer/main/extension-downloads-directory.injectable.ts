/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import directoryForTempInjectable from "../../../../common/app-paths/directory-for-temp/directory-for-temp.injectable";
import joinPathsInjectable from "../../../../common/path/join-paths.injectable";

/**
 * The directory main stages a tarball in before it is unpacked. Main picks the
 * path of each tarball in it, and unpacks a tarball only from it.
 *
 * It is taken from the app paths rather than from `os.tmpdir()`: main replaces
 * its environment with the one of the user's shell, so its `TMPDIR` may change
 * while the application runs.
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
