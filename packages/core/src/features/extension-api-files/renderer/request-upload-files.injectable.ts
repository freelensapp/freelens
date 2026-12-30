/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { uploadFilesChannel } from "../common/channels";

import type { UploadFilesRequest } from "../common/channels";

/**
 * Asks main to write files into a directory, and answers with their paths in
 * the order of the files. Rejects with the message of main when main refuses
 * the request or fails to write a file.
 */
export type RequestUploadFiles = (request: UploadFilesRequest) => Promise<string[]>;

const requestUploadFilesInjectable = getInjectable({
  id: "request-upload-files",
  instantiate: (di): RequestUploadFiles => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return async (request) => {
      const result = await requestFromChannel(uploadFilesChannel, request);

      if (!result.callWasSuccessful) {
        throw new Error(result.error);
      }

      return result.response;
    };
  },
});

export default requestUploadFilesInjectable;
