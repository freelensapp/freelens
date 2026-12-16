/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { action, compareStructural, computed, createAtom, observable, runInAction, untracked } from "mobx";
import { settleAsyncValue } from "../../../common/utils/async-computed";

import type { IAsyncComputed } from "../../../common/utils/async-computed";

export interface MetricsComputedOptions<Request, Value> {
  /**
   * What the user chose to see, such as the time range or the role of the nodes. A change of it replaces a refresh
   * that is still running, and cancels its request.
   */
  getSelection: () => unknown;

  /**
   * Everything the request asks, the clock included. Compared structurally: a new object with the same contents, as
   * a node store gives after any change of a node, sends nothing. A change that leaves the selection as it was, such
   * as the minute tick, waits until the running refresh settles.
   */
  getRequest: () => Request;

  /**
   * Sends the request. The signal drops it when a change of the selection replaces it.
   */
  request: (request: Request, signal: AbortSignal) => Promise<Value>;
}

interface Wanted<Request> {
  selection: unknown;
  request: Request;
  invalidation: number;
}

/**
 * The metrics of a view, refreshed one request at a time. Queries of a big cluster can take longer than the minute
 * between two refreshes, and a refresh that the next one replaced would still run in Prometheus to the end, for
 * nobody: so a refresh runs until it settles, unless the user changes what the view shows. It has the interface of
 * `asyncComputed` with `betweenUpdates: "show-latest-value"`, and is as lazy: nothing is requested before the value
 * is read.
 */
export function metricsComputed<Request, Value>({
  getSelection,
  getRequest,
  request,
}: MetricsComputedOptions<Request, Value>): IAsyncComputed<Value | undefined> {
  const valueBox = observable.box<Value | undefined>(undefined, { deep: false });
  const pendingBox = observable.box(false);
  const invalidation = observable.box(0);
  const settledAtom = createAtom("settled-refresh-of-metrics");

  const wanted = computed(
    (): Wanted<Request> => ({ selection: getSelection(), request: getRequest(), invalidation: invalidation.get() }),
    { equals: compareStructural },
  );

  let running: { wanted: Wanted<Request>; controller: AbortController } | undefined;
  let lastStarted: Wanted<Request> | undefined;

  const start = (next: Wanted<Request>) => {
    const current = { wanted: next, controller: new AbortController() };
    const settle = (update: () => void) => {
      // The answer of a replaced refresh is not wanted any more
      if (running !== current) {
        return;
      }

      settleAsyncValue(
        action(() => {
          running = undefined;
          update();
          pendingBox.set(false);
          settledAtom.reportChanged();
        }),
      );
    };

    running = current;
    lastStarted = next;
    runInAction(() => pendingBox.set(true));

    request(next.request, current.controller.signal).then(
      (value) => settle(() => valueBox.set(value)),
      (error) => {
        // Keep the latest value: the next change of the request tries again.
        settle(() => {});

        if (!current.controller.signal.aborted) {
          throw error;
        }
      },
    );
  };

  const refresh = (next: Wanted<Request>) => {
    if (running) {
      if (compareStructural(running.wanted, next)) {
        return;
      }

      // The clock, what the nodes are, or an invalidation: ask again once the running refresh settles.
      if (compareStructural(running.wanted.selection, next.selection)) {
        return;
      }

      running.controller.abort();
      running = undefined;
    } else if (lastStarted && compareStructural(lastStarted, next)) {
      return;
    }

    start(next);
  };

  const value = computed(
    () => {
      const next = wanted.get();

      settledAtom.reportObserved();
      untracked(() => refresh(next));

      return valueBox.get();
    },
    { name: "value-of-metrics-computed", keepAlive: true },
  );

  return {
    value,

    pending: computed(() => {
      value.get();

      return pendingBox.get();
    }),

    invalidate: () => {
      settleAsyncValue(() =>
        runInAction(() => {
          invalidation.set(invalidation.get() + 1);
        }),
      );
    },
  };
}
