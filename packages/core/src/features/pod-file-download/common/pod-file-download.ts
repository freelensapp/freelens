/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

export const downloadPodFileChannel = "pod-file-download:download";

export interface DownloadPodFileRequest {
  clusterId: string;
  namespace: string;
  podName: string;
  containerName: string;
  remotePath: string;
}
