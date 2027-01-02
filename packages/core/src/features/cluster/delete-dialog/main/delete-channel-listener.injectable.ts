/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { noop } from "@freelensapp/utilities";
import emitAppEventInjectable from "../../../../common/app-event-bus/emit-event.injectable";
import clusterFramesInjectable from "../../../../common/cluster-frames.injectable";
import clusterConnectionInjectable from "../../../../main/cluster/cluster-connection.injectable";
import removePathInjectable from "../../../../main/fs/remove.injectable";
import getFrameLocalStorageFilePathInjectable from "../../../frame-local-storage/main/frame-local-storage-file-path.injectable";
import withFrameLocalStorageFileLockInjectable from "../../../frame-local-storage/main/lock-frame-local-storage-file.injectable";
import proxyPasswordsInjectable from "../../../proxy-password/main/proxy-passwords.injectable";
import externalPrometheusSecretsInjectable from "../../external-prometheus-secret/main/external-prometheus-secrets.injectable";
import openShiftPrometheusTokensInjectable from "../../openshift-prometheus-token/main/openshift-prometheus-tokens.injectable";
import clustersStateInjectable from "../../storage/common/state.injectable";
import { deleteClusterChannel } from "../common/delete-channel";

const deleteClusterChannelListenerInjectable = getRequestChannelListenerInjectable({
  id: "delete-cluster-channel-listener",
  channel: deleteClusterChannel,
  getHandler: (di) => {
    const emitAppEvent = di.inject(emitAppEventInjectable);
    const clusterFrames = di.inject(clusterFramesInjectable);
    const getFrameLocalStorageFilePath = di.inject(getFrameLocalStorageFilePathInjectable);
    const withFrameLocalStorageFileLock = di.inject(withFrameLocalStorageFileLockInjectable);
    const deleteFile = di.inject(removePathInjectable);
    const clustersState = di.inject(clustersStateInjectable);

    return async (clusterId) => {
      emitAppEvent({ name: "cluster", action: "remove" });

      const cluster = clustersState.get(clusterId);

      if (!cluster) {
        return;
      }

      const clusterConnection = di.inject(clusterConnectionInjectable, cluster);

      clusterConnection.disconnect();
      clusterFrames.delete(cluster.id);
      clustersState.delete(cluster.id);

      await di.inject(openShiftPrometheusTokensInjectable).delete(cluster.id).catch(noop);
      await di.inject(proxyPasswordsInjectable).delete({ kind: "cluster", clusterId: cluster.id }).catch(noop);
      await di.inject(externalPrometheusSecretsInjectable).delete(cluster.id).catch(noop);

      // Remove the local storage file once the writes queued for it are done.
      // Main refuses any later write, as it no longer knows the cluster.
      const localStorageFilePath = getFrameLocalStorageFilePath({ type: "cluster", clusterId: cluster.id });

      await withFrameLocalStorageFileLock(localStorageFilePath, () => deleteFile(localStorageFilePath)).catch(noop);
    };
  },
});

export default deleteClusterChannelListenerInjectable;
