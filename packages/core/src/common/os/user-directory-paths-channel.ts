/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

/**
 * The directories of the user that main computes at start, and every frame requests from it.
 */
export interface UserDirectoryPaths {
  /**
   * The home directory: the directory for integration testing, or the home of the user in the password
   * database, which is not necessarily `$HOME`.
   */
  home: string;

  /**
   * `.kube` in the home of the user in the password database, also when integration testing.
   */
  kube: string;
}

export const userDirectoryPathsChannel = getRequestChannel<void, UserDirectoryPaths>("user-directory-paths");
