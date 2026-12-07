/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";

import type * as pty from "node-pty";

export interface NodeDrains {
  /**
   * The `kubectl drain` processes of this run, by `${clusterId}:${node}`.
   */
  readonly running: Map<string, pty.IPty>;
  /**
   * The terminals, by their session id, whose drain has ended in this run, so that a tab that
   * reconnects to them does not start it again.
   */
  readonly ended: Set<string>;
  /**
   * When this run of Freelens started. A drain asked for earlier comes from a tab restored after a
   * restart: that drain ended with the previous run.
   */
  readonly startedAt: number;
}

export const nodeDrainKey = (clusterId: string, node: string) => `${clusterId}:${node}`;

const nodeDrainsInjectable = getInjectable({
  id: "node-drains",
  instantiate: (): NodeDrains => ({
    running: new Map(),
    ended: new Set(),
    startedAt: performance.timeOrigin,
  }),
});

export default nodeDrainsInjectable;
