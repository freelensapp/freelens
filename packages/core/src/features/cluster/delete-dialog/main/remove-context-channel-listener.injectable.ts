/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import writeFileInjectable from "../../../../common/fs/write-file.injectable";
import { loadConfigFromString } from "../../../../common/kube-helpers";
import readKubeconfigFileInjectable from "../../../../common/kube-helpers/read-kubeconfig-file.injectable";
import resolveTildeInjectable from "../../../../common/path/resolve-tilde.injectable";
import lockFileInjectable from "../../../../main/fs/lock-file.injectable";
import getClusterByIdInjectable from "../../storage/common/get-by-id.injectable";
import { removeClusterContextChannel } from "../common/remove-context-channel";
import { removeContextFromKubeconfig } from "./remove-context-from-kubeconfig";

/**
 * Removes the context of a cluster from the cluster's kubeconfig, and sets the
 * current context the user chose. The file is read, changed and written under
 * one lock, so that a change made to it while the dialog was open is kept, and
 * it is changed in place, so that nothing else in it changes.
 */
const removeClusterContextChannelListenerInjectable = getRequestChannelListenerInjectable({
  id: "remove-cluster-context-channel-listener",
  channel: removeClusterContextChannel,
  getHandler: (di) => {
    const getClusterById = di.inject(getClusterByIdInjectable);
    const resolveTilde = di.inject(resolveTildeInjectable);
    const lockFile = di.inject(lockFileInjectable);
    const readKubeconfigFile = di.inject(readKubeconfigFileInjectable);
    const writeFile = di.inject(writeFileInjectable);

    return async ({ clusterId, kubeConfigPath, newCurrentContext }) => {
      const cluster = getClusterById(clusterId);

      if (!cluster) {
        throw new Error(`there is no cluster "${clusterId}"`);
      }

      if (kubeConfigPath !== cluster.kubeConfigPath.get()) {
        throw new Error(`"${kubeConfigPath}" is not the kubeconfig of the cluster`);
      }

      const contextName = cluster.contextName.get();
      const filePath = resolveTilde(kubeConfigPath);
      const release = await lockFile(filePath);

      try {
        const source = await readKubeconfigFile(filePath);
        const { config, error } = loadConfigFromString(source);

        // A file that does not validate is not a kubeconfig to change.
        if (error) {
          throw new Error(`the kubeconfig is not valid: ${error.message}`);
        }

        const contextsLeft = config.contexts.filter((context) => context.name !== contextName);

        if (newCurrentContext !== undefined && !contextsLeft.some((context) => context.name === newCurrentContext)) {
          throw new Error(`there is no context "${newCurrentContext}" left in the kubeconfig`);
        }

        // Only the context and the current context change: the rest of the file
        // stays as the user wrote it, including what the model does not know.
        const contents = removeContextFromKubeconfig(source, { contextName, newCurrentContext });

        await writeFile(filePath, contents);
      } finally {
        await release();
      }
    };
  },
});

export default removeClusterContextChannelListenerInjectable;
