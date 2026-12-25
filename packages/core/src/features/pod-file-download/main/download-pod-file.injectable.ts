/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { ipcMainHandle } from "../../../common/ipc";
import electronDialogInjectable from "../../../main/electron-app/features/electron-dialog.injectable";
import execFileInjectable from "../../../main/fs/exec-file.injectable";
import kubeconfigManagerInjectable from "../../../main/kubeconfig-manager/kubeconfig-manager.injectable";
import createKubectlInjectable from "../../../main/kubectl/create-kubectl.injectable";
import getClusterByIdInjectable from "../../cluster/storage/common/get-by-id.injectable";
import { type DownloadPodFileRequest, downloadPodFileChannel } from "../common/pod-file-download";

import type { IpcMainInvokeEvent } from "electron";

const downloadPodFileInjectable = getInjectable({
  id: "download-pod-file",
  instantiate: (di) => {
    const getClusterById = di.inject(getClusterByIdInjectable);
    const createKubectl = di.inject(createKubectlInjectable);
    const execFile = di.inject(execFileInjectable);
    const electronDialog = di.inject(electronDialogInjectable);

    ipcMainHandle(downloadPodFileChannel, async (_event: IpcMainInvokeEvent, request: DownloadPodFileRequest) => {
      const cluster = getClusterById(request.clusterId as never);

      if (!cluster) {
        throw new Error(`Cluster not found: ${request.clusterId}`);
      }

      const remoteFileName = request.remotePath.split("/").filter(Boolean).pop() ?? "file";
      const saveDialogResult = await electronDialog.showSaveDialog({
        title: `Download ${remoteFileName}`,
        defaultPath: remoteFileName,
      });

      if (saveDialogResult.canceled || !saveDialogResult.filePath) {
        return;
      }

      const kubectl = createKubectl(cluster.version.get(), {
        clusterKubectlPath: cluster.preferences.kubectlPath,
      });
      const kubeconfigManager = di.inject(kubeconfigManagerInjectable, cluster);
      const { kubeconfigPath } = await kubeconfigManager.ensurePaths();
      const kubectlPath = await kubectl.getPath();

      const execResult = await execFile(kubectlPath, [
        "--kubeconfig",
        kubeconfigPath,
        "cp",
        `${request.namespace}/${request.podName}:${request.remotePath}`,
        saveDialogResult.filePath,
        "-c",
        request.containerName,
      ]);

      if (!execResult.callWasSuccessful) {
        throw new Error(`kubectl cp failed: ${execResult.error.stderr ?? execResult.error.message}`);
      }
    });
  },
  lifecycle: lifecycleEnum.singleton,
  causesSideEffects: true,
});

export default downloadPodFileInjectable;
