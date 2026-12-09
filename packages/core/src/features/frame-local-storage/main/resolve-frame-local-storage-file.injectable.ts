/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import getClusterByIdInjectable from "../../cluster/storage/common/get-by-id.injectable";
import getFrameLocalStorageFilePathInjectable from "./frame-local-storage-file-path.injectable";

import type { Result } from "@freelensapp/utilities";

export type ResolveFrameLocalStorageFile = (storage: unknown) => Result<string, string>;

/**
 * The file of the local storage a frame names in a request. Main accepts only
 * the storage of the application and the one of a cluster it knows, so a
 * request can never name another file.
 */
const resolveFrameLocalStorageFileInjectable = getInjectable({
  id: "resolve-frame-local-storage-file",
  instantiate: (di): ResolveFrameLocalStorageFile => {
    const getClusterById = di.inject(getClusterByIdInjectable);
    const getFrameLocalStorageFilePath = di.inject(getFrameLocalStorageFilePathInjectable);

    return (storage) => {
      if (typeof storage !== "object" || storage === null || !("type" in storage)) {
        return { callWasSuccessful: false, error: "The local storage is neither the application's nor a cluster's." };
      }

      if (storage.type === "app") {
        return { callWasSuccessful: true, response: getFrameLocalStorageFilePath({ type: "app" }) };
      }

      if (storage.type !== "cluster" || !("clusterId" in storage) || typeof storage.clusterId !== "string") {
        return { callWasSuccessful: false, error: "The local storage is neither the application's nor a cluster's." };
      }

      const cluster = getClusterById(storage.clusterId);

      if (!cluster) {
        return { callWasSuccessful: false, error: `There is no cluster with the id "${storage.clusterId}".` };
      }

      return {
        callWasSuccessful: true,
        response: getFrameLocalStorageFilePath({ type: "cluster", clusterId: cluster.id }),
      };
    };
  },
});

export default resolveFrameLocalStorageFileInjectable;
