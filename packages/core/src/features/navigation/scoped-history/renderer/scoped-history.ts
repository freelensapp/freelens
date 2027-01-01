/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Action, createPath } from "@freelensapp/routing";
import { action, computed, observable } from "mobx";

import type { Location, To } from "@freelensapp/routing";

import type { IComputedValue } from "mobx";

import type { HistoryDirection } from "../common/channels";

export interface ScopedHistorySource {
  readonly location: Location;
  push(to: To): void;
  listen(listener: (location: Location, action: Action) => void): () => void;
}

interface Entry {
  readonly path: string;

  /**
   * The keys of the browser history entries that show this page: one for the
   * visit itself, and one more for every time back or forward returned to it.
   */
  readonly keys: Set<string>;
}

const maxEntries = 100;

/**
 * The history of the pages of a single frame.
 *
 * The browser keeps one session history for a window, joint over the root
 * frame and every cluster frame, and a step back or forward in it restores
 * every frame to where it was at that point, so it can switch to another
 * cluster. This history records the pages of its own frame only, and moves
 * between them by pushing the page it moves to: the joint history only grows,
 * and no other frame moves.
 *
 * `isInScope` leaves pages out: the root frame leaves out the views of
 * clusters, so that it never steps into one. While the frame shows a page left
 * out, back and forward are disabled.
 */
export class ScopedHistory {
  private readonly entries = observable.array<Entry>([], { deep: false });
  private readonly index = observable.box(-1);
  private readonly inScope = observable.box(false);
  private pendingIndex: number | undefined;

  readonly canGoBack: IComputedValue<boolean> = computed(() => this.inScope.get() && this.index.get() > 0);

  readonly canGoForward: IComputedValue<boolean> = computed(
    () => this.inScope.get() && this.index.get() < this.entries.length - 1,
  );

  readonly dispose: () => void;

  constructor(
    private readonly source: ScopedHistorySource,
    private readonly isInScope: (location: Location) => boolean,
  ) {
    this.onChange(source.location, Action.Push);
    this.dispose = source.listen(this.onChange);
  }

  /**
   * The page a step back or forward leads to, or `undefined` when that step is disabled.
   */
  peek(direction: HistoryDirection): string | undefined {
    const target = this.getTarget(direction);

    return target === undefined ? undefined : this.entries[target].path;
  }

  readonly go = action((direction: HistoryDirection) => {
    const target = this.getTarget(direction);

    if (target === undefined) {
      return;
    }

    this.pendingIndex = target;

    try {
      this.source.push(this.entries[target].path);
    } finally {
      this.pendingIndex = undefined;
    }
  });

  private readonly onChange = action((location: Location, historyAction: Action) => {
    const path = createPath(location);
    const pendingIndex = this.pendingIndex;

    this.pendingIndex = undefined;

    if (pendingIndex !== undefined && this.entries[pendingIndex]?.path === path) {
      this.entries[pendingIndex].keys.add(location.key);
      this.index.set(pendingIndex);
      this.inScope.set(true);

      return;
    }

    if (!this.isInScope(location)) {
      if (historyAction === Action.Push) {
        // A new visit drops the pages ahead, as it does in a browser.
        this.truncateForward();
      }

      this.inScope.set(false);

      return;
    }

    const wasInScope = this.inScope.get();

    this.inScope.set(true);

    if (historyAction === Action.Pop) {
      const index = this.entries.findIndex((entry) => entry.keys.has(location.key));

      if (index >= 0) {
        this.index.set(index);

        return;
      }
    }

    const current = this.entries[this.index.get()] as Entry | undefined;

    if (current?.path === path) {
      // The same page again, as the duplicate that `navigate` pushes and takes back.
      current.keys.add(location.key);

      return;
    }

    if (historyAction === Action.Replace && wasInScope && current) {
      this.entries[this.index.get()] = { path, keys: new Set([location.key]) };

      return;
    }

    this.truncateForward();
    this.entries.push({ path, keys: new Set([location.key]) });

    if (this.entries.length > maxEntries) {
      this.entries.splice(0, this.entries.length - maxEntries);
    }

    this.index.set(this.entries.length - 1);
  });

  private getTarget(direction: HistoryDirection): number | undefined {
    const canGo = direction === "back" ? this.canGoBack : this.canGoForward;

    return canGo.get() ? this.index.get() + (direction === "back" ? -1 : 1) : undefined;
  }

  private truncateForward() {
    this.entries.splice(this.index.get() + 1);
  }
}
