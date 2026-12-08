/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import * as yaml from "js-yaml";
import writeFileInjectable from "../../../../common/fs/write-file.injectable";
import { loadConfigFromString } from "../../../../common/kube-helpers";
import readKubeconfigFileInjectable from "../../../../common/kube-helpers/read-kubeconfig-file.injectable";
import resolveTildeInjectable from "../../../../common/path/resolve-tilde.injectable";
import lockFileInjectable from "../../../../main/fs/lock-file.injectable";
import getClusterByIdInjectable from "../../storage/common/get-by-id.injectable";
import { removeClusterContextChannel } from "../common/remove-context-channel";

/**
 * Removes the context of a cluster from the cluster's kubeconfig, and sets the
 * current context the user chose. The file is read, changed and written under
 * one lock, so that a change made to it while the dialog was open is kept.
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
        const { config, error } = loadConfigFromString(await readKubeconfigFile(filePath));

        // What did not validate would be dropped from the file on writing it.
        if (error) {
          throw new Error(`the kubeconfig is not valid: ${error.message}`);
        }

        config.contexts = config.contexts.filter((context) => context.name !== contextName);

        if (newCurrentContext !== undefined) {
          if (!config.contexts.some((context) => context.name === newCurrentContext)) {
            throw new Error(`there is no context "${newCurrentContext}" left in the kubeconfig`);
          }

          config.setCurrentContext(newCurrentContext);
        }

        // What `dumpYaml` of @kubernetes/client-node writes for a kubeconfig.
        const contents = yaml.dump(JSON.parse(config.exportConfig()));

        await writeFile(filePath, contents);
      } finally {
        await release();
      }
    };
  },
});

export default removeClusterContextChannelListenerInjectable;
