/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { Handler } from "./handler";
import type { SleepAction } from "./sleep-action";

/**
 * Defines a specific action that should be taken in a lifecycle hook of a container. Exactly one
 * of the actions must be specified.
 */
export interface LifecycleHandler extends Handler {
  sleep?: SleepAction;
}
