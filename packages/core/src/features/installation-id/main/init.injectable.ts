/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeApplicationIsLoadingInjectionToken } from "@freelensapp/application";
import { loggerInjectionToken } from "@freelensapp/logger";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import readFileInjectable from "../../../common/fs/read-file.injectable";
import writeFileInjectable from "../../../common/fs/write-file.injectable";
import { getInjectablesForInitializable } from "../../../common/initializable-state/create";
import joinPathsInjectable from "../../../common/path/join-paths.injectable";
import { installationIdInitializable } from "../common/token";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const {
  stateInjectable: installationIdStateInjectable,
  initializationInjectable: installationIdInitializationInjectable,
} = getInjectablesForInitializable({
  token: installationIdInitializable,
  phase: beforeApplicationIsLoadingInjectionToken,
  init: async (di) => {
    const readFile = di.inject(readFileInjectable);
    const writeFile = di.inject(writeFileInjectable);
    const logger = di.inject(loggerInjectionToken);
    const filePath = di.inject(joinPathsInjectable)(di.inject(directoryForUserDataInjectable), "installation-id");

    try {
      const stored = (await readFile(filePath)).trim();

      if (uuidPattern.test(stored)) {
        return stored;
      }
    } catch {
      // Not written yet.
    }

    const installationId = globalThis.crypto.randomUUID();

    try {
      await writeFile(filePath, `${installationId}\n`);
    } catch (error) {
      // The identifier then lasts for this run only, which is what a missing file means anyway.
      logger.warn(`[INSTALLATION-ID]: cannot write ${filePath}: ${error}`);
    }

    return installationId;
  },
});
