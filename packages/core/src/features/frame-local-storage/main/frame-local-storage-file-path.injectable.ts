/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import joinPathsInjectable from "../../../common/path/join-paths.injectable";
import directoryForLensLocalStorageInjectable from "./directory-for-lens-local-storage.injectable";

import type { FrameLocalStorage } from "../common/channels";

export type GetFrameLocalStorageFilePath = (storage: FrameLocalStorage) => string;

/**
 * The file of a local storage: `<userData>/lens-local-storage/app.json` for
 * the root frame, `<clusterId>.json` for the frame of a cluster.
 */
const getFrameLocalStorageFilePathInjectable = getInjectable({
  id: "get-frame-local-storage-file-path",
  instantiate: (di): GetFrameLocalStorageFilePath => {
    const joinPaths = di.inject(joinPathsInjectable);
    const directoryForLensLocalStorage = di.inject(directoryForLensLocalStorageInjectable);

    return (storage) =>
      joinPaths(directoryForLensLocalStorage, `${storage.type === "app" ? "app" : storage.clusterId}.json`);
  },
});

export default getFrameLocalStorageFilePathInjectable;
