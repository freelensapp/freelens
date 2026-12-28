/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type BeadGroup, placeBeadGroup } from "./bead-layout";
import { type LedLines, type LinesToLead, leadLines } from "./bead-lines";

import type { Block } from "./layout";

export interface PlacedGroup {
  readonly key: string;
  readonly block: Block;
}

/** What takes too long for the window: placing a group of beads, or leading the lines between the frames of a map. */
export type BeadJob = BeadGroup | LinesToLead;

export type DoneBeadJob = PlacedGroup | { readonly key: string; readonly lines: LedLines };

export const doBeadJob = (job: BeadJob): DoneBeadJob =>
  "beads" in job ? { key: job.key, lines: leadLines(job) } : { key: job.key, block: placeBeadGroup(job) };

/** Does jobs later, one after the other. */
export interface BeadWorker {
  readonly place: (jobs: readonly BeadJob[]) => void;
  /** Gives up what is not done yet, at once. It can do others afterwards. */
  readonly stop: () => void;
}

export type CreateBeadWorker = (onDone: (done: DoneBeadJob) => void) => BeadWorker;

/** Does the jobs in the window, which stops for each of them. For where there is no worker. */
export const createBeadWorkerInWindow: CreateBeadWorker = (onDone) => {
  let waiting: BeadJob[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    const job = waiting.shift();

    timer = waiting.length > 0 ? setTimeout(next) : undefined;
    if (job) onDone(doBeadJob(job));
  };

  return {
    place: (jobs) => {
      waiting.push(...jobs);
      timer ??= setTimeout(next);
    },
    stop: () => {
      clearTimeout(timer);
      timer = undefined;
      waiting = [];
    },
  };
};
