/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { Result } from "@freelensapp/utilities";

import type { LensExtensionId } from "../../../../extensions/installed-extension";

/**
 * Uninstall an extension, which main does, as it owns the extension discovery
 * and the files of the installs. A failure is the message to show to the user.
 */
export const uninstallExtensionChannel = getRequestChannel<LensExtensionId, Result<void, string>>(
  "uninstall-extension",
);
