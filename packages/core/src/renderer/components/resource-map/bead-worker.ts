/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type BeadGroup, placeBeadGroup } from "./bead-layout";

import type { Block } from "./layout";

export interface PlacedGroup {
  readonly key: string;
  readonly block: Block;
}

/** Places groups of beads later, one after the other. */
export interface BeadWorker {
  readonly place: (groups: readonly BeadGroup[]) => void;
  /** Gives up what is not placed yet, at once. It can place others afterwards. */
  readonly stop: () => void;
}

export type CreateBeadWorker = (onPlaced: (placed: PlacedGroup) => void) => BeadWorker;

/** Places the groups in the window, which stops for each of them. For where there is no worker. */
export const createBeadWorkerInWindow: CreateBeadWorker = (onPlaced) => {
  let waiting: BeadGroup[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    const group = waiting.shift();

    timer = waiting.length > 0 ? setTimeout(next) : undefined;
    if (group) onPlaced({ key: group.key, block: placeBeadGroup(group) });
  };

  return {
    place: (groups) => {
      waiting.push(...groups);
      timer ??= setTimeout(next);
    },
    stop: () => {
      clearTimeout(timer);
      timer = undefined;
      waiting = [];
    },
  };
};
