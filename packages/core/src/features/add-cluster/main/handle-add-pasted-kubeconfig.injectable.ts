/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import * as uuid from "uuid";
import getCustomKubeConfigFilePathInjectable from "../../../common/app-paths/get-custom-kube-config-directory/get-custom-kube-config-directory.injectable";
import writeFileInjectable from "../../../common/fs/write-file.injectable";
import { addPastedKubeconfigChannel } from "../common/channels";

const handleAddPastedKubeconfigInjectable = getRequestChannelListenerInjectable({
  id: "handle-add-pasted-kubeconfig",
  channel: addPastedKubeconfigChannel,
  getHandler: (di) => {
    const getCustomKubeConfigFilePath = di.inject(getCustomKubeConfigFilePathInjectable);
    const writeFile = di.inject(writeFileInjectable);

    return async (content) => {
      try {
        await writeFile(getCustomKubeConfigFilePath(uuid.v4()), content, { encoding: "utf-8", mode: 0o600 });

        return { callWasSuccessful: true };
      } catch (error) {
        // The text travels as a value: a rejected request would prefix it with
        // Electron's own text, which the user would see.
        return { callWasSuccessful: false, error: String(error) };
      }
    };
  },
});

export default handleAddPastedKubeconfigInjectable;
