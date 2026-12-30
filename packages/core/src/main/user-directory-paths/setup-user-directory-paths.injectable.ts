/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { tmpdir } from "node:os";
import { beforeAnythingInjectionToken } from "@freelensapp/application-for-electron-main";
import { getInjectable } from "@ogre-tools/injectable";
import userDirectoryPathsStateInjectable from "../../common/os/user-directory-paths-state.injectable";
import joinPathsInjectable from "../../common/path/join-paths.injectable";
import appNameInjectable from "../../common/vars/app-name.injectable";
import userInfoInjectable from "../../common/vars/user-info.injectable";
import directoryForIntegrationTestingInjectable from "../app-paths/directory-for-integration-testing/directory-for-integration-testing.injectable";

const setupUserDirectoryPathsInjectable = getInjectable({
  id: "setup-user-directory-paths",

  instantiate: (di) => ({
    run: () => {
      const joinPaths = di.inject(joinPathsInjectable);
      const { homedir } = di.inject(userInfoInjectable);
      const directoryForIntegrationTesting = di.inject(directoryForIntegrationTestingInjectable);

      const home =
        directoryForIntegrationTesting && directoryForIntegrationTesting.startsWith(tmpdir())
          ? joinPaths(directoryForIntegrationTesting, di.inject(appNameInjectable), "home")
          : homedir;

      di.inject(userDirectoryPathsStateInjectable).set({
        home,
        // The directory for integration testing does not apply to it: the integration tests need
        // the real `~/.kube/config`, which has the context of their kind cluster.
        kube: joinPaths(homedir, ".kube"),
      });

      // Keeps the runnable synchronous, as `RunnableSync` requires.
      return undefined;
    },
  }),

  injectionToken: beforeAnythingInjectionToken,
});

export default setupUserDirectoryPathsInjectable;
