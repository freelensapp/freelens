/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getGlobalOverride } from "@freelensapp/test-utils";
import { createBeadWorkerInWindow } from "./bead-worker";
import createBeadWorkerInjectable from "./create-bead-worker.injectable";

// jsdom has no workers.
export default getGlobalOverride(createBeadWorkerInjectable, () => createBeadWorkerInWindow);
