/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import ipcRendererInjectable from "../../../renderer/utils/channel/ipc-renderer.injectable";
import { type DownloadPodFileRequest, downloadPodFileChannel } from "../common/pod-file-download";

export type RequestDownloadPodFile = (request: DownloadPodFileRequest) => Promise<void>;

const requestDownloadPodFileInjectable = getInjectable({
  id: "request-download-pod-file",
  instantiate: (di): RequestDownloadPodFile => {
    const ipcRenderer = di.inject(ipcRendererInjectable);

    return (request) => ipcRenderer.invoke(downloadPodFileChannel, request) as Promise<void>;
  },
});

export default requestDownloadPodFileInjectable;
