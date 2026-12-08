/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getGlobalOverride } from "@freelensapp/test-utils";
import lockFileInjectable from "./lock-file.injectable";

export default getGlobalOverride(lockFileInjectable, () => async (filePath) => {
  throw new Error(`tried to lock "${filePath}" without override`);
});
