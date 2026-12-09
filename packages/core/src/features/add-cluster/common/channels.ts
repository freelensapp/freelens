/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { Result } from "@freelensapp/utilities";

export interface PastedKubeconfigContext {
  name: string;
  /**
   * Why the context cannot be added on its own, when it cannot.
   */
  error?: string;
}

export interface PastedKubeconfig {
  /**
   * Every context of the kubeconfig, in the order of the kubeconfig.
   */
  contexts: PastedKubeconfigContext[];
  /**
   * Why the kubeconfig does not validate, when it does not.
   */
  error?: string;
}

/**
 * Parses a kubeconfig pasted into the add cluster view, which main does, as
 * parsing it needs @kubernetes/client-node.
 */
export const parsePastedKubeconfigChannel = getRequestChannel<string, PastedKubeconfig>("parse-pasted-kubeconfig");

/**
 * Writes a kubeconfig pasted into the add cluster view to a new file of the
 * kubeconfigs of Freelens, which main does, as it owns the files. A failure is
 * the text to show to the user.
 */
export const addPastedKubeconfigChannel = getRequestChannel<string, Result<void, string>>("add-pasted-kubeconfig");
