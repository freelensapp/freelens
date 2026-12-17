/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { LifecycleHandler } from "./lifecycle-handler";

/**
 * Lifecycle describes actions that the management system should take in response to container
 * lifecycle events. For the PostStart and PreStop lifecycle handlers, management of the container
 * blocks until the action is complete, unless the container process fails, in which case the
 * handler is aborted.
 */
export interface Lifecycle {
  /**
   * Called immediately after a container is created. If the handler fails, the container is
   * terminated and restarted according to its restart policy.
   */
  postStart?: LifecycleHandler;

  /**
   * Called immediately before a container is terminated due to an API request or a management
   * event such as a failed probe, preemption or resource contention.
   */
  preStop?: LifecycleHandler;

  /**
   * The signal, such as `SIGTERM` or `SIGRTMIN+1`, sent to the container when it is stopped.
   * When unset, the signal defined in the container image is used, or the default of the
   * container runtime. Requires the `ContainerStopSignals` feature gate and `spec.os.name` of the
   * pod.
   */
  stopSignal?: string;
}
