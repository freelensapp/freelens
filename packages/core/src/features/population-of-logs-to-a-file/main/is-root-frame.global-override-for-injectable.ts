/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getGlobalOverride } from "@freelensapp/test-utils";
import isRootFrameInjectable from "./is-root-frame.injectable";

// The fake message bridge gives every frame the same sender, and the window of
// the application builder is the root frame unless a test says otherwise.
export default getGlobalOverride(isRootFrameInjectable, () => () => true);
