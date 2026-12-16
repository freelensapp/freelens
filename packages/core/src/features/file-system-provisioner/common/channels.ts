/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { Result } from "@freelensapp/utilities";

/**
 * The data folder of an extension, by the store name of the extension. Main
 * names the folder, records it and creates it, so every process gets the same
 * folder for the same store name. A failure carries the message of the error.
 */
export const extensionDataFolderChannel = getRequestChannel<string, Result<string, string>>("extension-data-folder");
