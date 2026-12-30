/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import requestPathKindInjectable from "../../../features/path-kind/renderer/request-path-kind.injectable";
import installFromDirectoryInjectable from "./attempt-install/install-from-directory.injectable";
import installFromFileInjectable from "./attempt-install/install-from-file.injectable";

export type AttemptInstalls = (paths: string[]) => Promise<void>;

/**
 * Install everything that was dropped on the window or picked in the file
 * dialog. A dropped directory is a development install, the same as one typed
 * into the install field.
 */
const attemptInstallsInjectable = getInjectable({
  id: "attempt-installs",

  instantiate: (di): AttemptInstalls => {
    const installFromFile = di.inject(installFromFileInjectable);
    const installFromDirectory = di.inject(installFromDirectoryInjectable);
    const requestPathKind = di.inject(requestPathKindInjectable);

    return async (paths) => {
      await Promise.allSettled(
        paths.map(async (filePath) => {
          const answer = await requestPathKind(filePath).catch(() => undefined);

          return answer && "kind" in answer && answer.kind === "directory"
            ? installFromDirectory(filePath)
            : installFromFile(filePath);
        }),
      );
    };
  },
});

export default attemptInstallsInjectable;
