/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The first import of the entry of main and of the renderer, so that the guard
// is in place before any module that listens to the fault signals is
// evaluated. See fault-signal-guard.ts.

import { installFaultSignalGuard } from "./fault-signal-guard";

installFaultSignalGuard();
