/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { loadConfigFromString, splitConfig } from "../../../main/kube-helpers";
import { parsePastedKubeconfigChannel } from "../common/channels";

import type { PastedKubeconfig } from "../common/channels";

export const parsePastedKubeconfig = (content: string): PastedKubeconfig => {
  const { config, error } = loadConfigFromString(content);

  return {
    contexts: splitConfig(config).map(({ config, validationResult }) => ({
      name: config.currentContext,
      error: validationResult.error?.toString(),
    })),
    error: error?.toString(),
  };
};

const handleParsePastedKubeconfigInjectable = getRequestChannelListenerInjectable({
  id: "handle-parse-pasted-kubeconfig",
  channel: parsePastedKubeconfigChannel,
  getHandler: () => async (content) => {
    try {
      return parsePastedKubeconfig(content);
    } catch (error) {
      // A paste that is not YAML at all: show why rather than nothing.
      return { contexts: [], error: String(error) };
    }
  },
});

export default handleParsePastedKubeconfigInjectable;
