/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import requestPathKindInjectable from "../../../../../path-kind/renderer/request-path-kind.injectable";

export interface SyncKind {
  type: "file" | "folder" | "unknown";
}

export type DiscoverKubeconfigSyncKind = (path: string) => Promise<[string, SyncKind]>;

const discoverKubeconfigSyncKindInjectable = getInjectable({
  id: "discover-kubeconfig-sync-kind",
  instantiate: (di): DiscoverKubeconfigSyncKind => {
    const requestPathKind = di.inject(requestPathKindInjectable);
    const logger = di.inject(loggerInjectionToken);

    return async (path) => {
      try {
        // main follows symlinks, as the stat(2) linux syscall does
        const answer = await requestPathKind(path);

        if ("error" in answer) {
          logger.warn(`[KUBECONFIG-SYNCS]: failed to stat entry: ${answer.error}`, { answer });

          return [path, { type: "unknown" }];
        }

        if (answer.kind === "file") {
          return [path, { type: "file" }];
        }

        if (answer.kind === "directory") {
          return [path, { type: "folder" }];
        }

        logger.warn("[KUBECONFIG-SYNCS]: unknown stat entry", { answer });

        return [path, { type: "unknown" }];
      } catch (error) {
        logger.warn(`[KUBECONFIG-SYNCS]: failed to stat entry: ${error}`, { error });

        return [path, { type: "unknown" }];
      }
    };
  },
});

export default discoverKubeconfigSyncKindInjectable;
