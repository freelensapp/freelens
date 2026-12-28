/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type LedLines, noLedLines } from "./bead-lines";

import type { CreateBeadWorker } from "./bead-worker";
import type { Block, Layout, PreparedLayout } from "./layout";

/** A layout whose beads are placed later. */
export interface LayoutPlan extends PreparedLayout {
  /** Differs between plans when the map cannot show the places of the one while it waits for the other. */
  readonly scope: string;
}

export interface BeadPlacer {
  /** Takes the latest plan of the map, or none when all of the map is placed. */
  readonly follow: (plan: LayoutPlan | undefined) => void;
  /** Drops everything. */
  readonly stop: () => void;
}

/**
 * Places the beads of the latest plan of a map, and then leads its lines around them. The one before it is dropped with what runs for it, unless the new one
 * needs that too.
 *
 * With changes that come faster than a layout takes, no plan would ever be ready that way. So after one was dropped, the
 * next one of the same scope runs to its end. Of those that come meanwhile, only the latest is kept, and follows it.
 */
export const createBeadPlacer = (
  createBeadWorker: CreateBeadWorker,
  onPlaced: (plan: LayoutPlan, layout: Layout) => void,
): BeadPlacer => {
  let current: LayoutPlan | undefined;
  let next: LayoutPlan | undefined;
  let hasDropped = false;
  /** The groups of the current plan that are ready, and the keys of what the worker has to do. */
  const placed = new Map<string, Block>();
  const running = new Set<string>();
  /** The layout of the current plan, once only its lines are missing. */
  let withoutLines: Layout | undefined;

  const worker = createBeadWorker((done) => {
    running.delete(done.key);

    if ("lines" in done) {
      deliver(done.lines);
    } else {
      placed.set(done.key, done.block);
      finish();
    }
  });

  const giveUp = () => {
    if (running.size > 0) worker.stop();
    running.clear();
    withoutLines = undefined;
  };

  const reset = () => {
    giveUp();
    placed.clear();
    [current, next, hasDropped] = [undefined, undefined, false];
  };

  const finish = () => {
    if (!current || running.size > 0) return;

    withoutLines = current.finish(placed);

    const job = current.toLead(withoutLines);

    if (job.lines.length === 0) return deliver(noLedLines);

    running.add(job.key);
    worker.place([job]);
  };

  const deliver = (lines: LedLines) => {
    if (!current || !withoutLines) return;

    const [ready, waiting, layout] = [current, next, { ...withoutLines, lines }];

    [current, next, hasDropped, withoutLines] = [undefined, undefined, false, undefined];
    onPlaced(ready, layout);
    if (waiting) start(waiting);
    else placed.clear();
  };

  const start = (plan: LayoutPlan) => {
    current = plan;
    next = undefined;

    for (const key of placed.keys()) {
      if (!plan.groups.has(key)) placed.delete(key);
    }

    const missing = [...plan.groups.values()].filter(({ key }) => !placed.has(key) && !running.has(key));

    for (const { key } of missing) running.add(key);
    if (missing.length > 0) worker.place(missing);
    finish();
  };

  return {
    follow: (plan) => {
      if (plan && (plan === current || plan === next)) return;
      // The places of another scope can be wrong here, also those of the same groups.
      if (!plan || (current && plan.scope !== current.scope)) reset();
      if (!plan) return;

      const isNeeded = [...running].every((key) => plan.groups.has(key));

      if (!isNeeded && hasDropped) {
        next = plan;

        return;
      }

      if (!isNeeded) {
        giveUp();
        hasDropped = true;
      }

      start(plan);
    },
    stop: () => {
      reset();
      // Also when it has nothing to do.
      worker.stop();
    },
  };
};
