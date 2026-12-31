/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { action, compareStructural, computed, createAtom, observable, runInAction, untracked } from "mobx";
import { settleAsyncValue } from "../../../common/utils/async-computed";

import type { IComputedValue } from "mobx";

import type { IAsyncComputed } from "../../../common/utils/async-computed";

interface RefreshOptions<Selection, Request> {
  /**
   * What the user chose to see, such as the time range or the role of the nodes. A change of it replaces a refresh
   * that is still running, and cancels its request.
   */
  getSelection: () => Selection;

  /**
   * Everything the request asks, the clock included. Compared structurally: a new object with the same contents, as
   * a node store gives after any change of a node, sends nothing. A change that leaves the selection as it was, such
   * as the minute tick, waits until the running refresh settles.
   */
  getRequest: () => Request;
}

export interface MetricsComputedOptions<Request, Value> extends RefreshOptions<unknown, Request> {
  /**
   * Sends the request. The signal drops it when a change of the selection replaces it.
   */
  request: (request: Request, signal: AbortSignal) => Promise<Value>;
}

interface Wanted<Selection, Request> {
  selection: Selection;
  request: Request;
  invalidation: number;
}

interface RefreshesOptions<Selection, Request> extends RefreshOptions<Selection, Request> {
  /**
   * Runs one refresh, and settles once all of it has. `show` changes what the view shows, unless a change of the
   * selection replaced the refresh in the meantime.
   */
  run: (wanted: Wanted<Selection, Request>, signal: AbortSignal, show: (update: () => void) => void) => Promise<void>;

  /**
   * Changes what the view shows as a refresh starts.
   */
  begin?: (wanted: Wanted<Selection, Request>) => void;
}

interface Refreshes {
  /** Starts the refresh that is wanted, when it is time to: to be called in the computed that the view reads. */
  track: () => void;
  pending: () => boolean;
  invalidate: () => void;
}

/**
 * Refreshes one at a time. Queries of a big cluster can take longer than the minute between two refreshes, and a
 * refresh that the next one replaced would still run in Prometheus to the end, for nobody: so a refresh runs until it
 * settles, unless the user changes what the view shows.
 */
function refreshesOneAtATime<Selection, Request>({
  getSelection,
  getRequest,
  run,
  begin,
}: RefreshesOptions<Selection, Request>): Refreshes {
  const pendingBox = observable.box(false);
  const invalidation = observable.box(0);
  const settledAtom = createAtom("settled-refresh-of-metrics");

  const wanted = computed(
    (): Wanted<Selection, Request> => ({
      selection: getSelection(),
      request: getRequest(),
      invalidation: invalidation.get(),
    }),
    { equals: compareStructural },
  );

  let running: { wanted: Wanted<Selection, Request>; controller: AbortController } | undefined;
  let lastStarted: Wanted<Selection, Request> | undefined;

  const start = (next: Wanted<Selection, Request>) => {
    const current = { wanted: next, controller: new AbortController() };
    const show = (update: () => void) => {
      // What a replaced refresh answers is not wanted any more
      if (running === current) {
        settleAsyncValue(action(update));
      }
    };
    const settle = () =>
      show(() => {
        running = undefined;
        pendingBox.set(false);
        settledAtom.reportChanged();
      });

    running = current;
    lastStarted = next;
    runInAction(() => {
      pendingBox.set(true);
      begin?.(next);
    });

    run(next, current.controller.signal, show).then(settle, (error) => {
      // Keep what is shown: the next change of the request tries again.
      settle();

      if (!current.controller.signal.aborted) {
        throw error;
      }
    });
  };

  const refresh = (next: Wanted<Selection, Request>) => {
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

  return {
    track: () => {
      const next = wanted.get();

      settledAtom.reportObserved();
      untracked(() => refresh(next));
    },

    pending: () => pendingBox.get(),

    invalidate: () => {
      settleAsyncValue(() =>
        runInAction(() => {
          invalidation.set(invalidation.get() + 1);
        }),
      );
    },
  };
}

/**
 * The metrics of a view, refreshed one request at a time. It has the interface of `asyncComputed` with
 * `betweenUpdates: "show-latest-value"`, and is as lazy: nothing is requested before the value is read.
 */
export function metricsComputed<Request, Value>({
  getSelection,
  getRequest,
  request,
}: MetricsComputedOptions<Request, Value>): IAsyncComputed<Value | undefined> {
  const valueBox = observable.box<Value | undefined>(undefined, { deep: false });
  const refreshes = refreshesOneAtATime({
    getSelection,
    getRequest,
    run: async (wanted, signal, show) => {
      const answer = await request(wanted.request, signal);

      show(() => valueBox.set(answer));
    },
  });

  const value = computed(
    () => {
      refreshes.track();

      return valueBox.get();
    },
    { name: "value-of-metrics-computed", keepAlive: true },
  );

  return {
    value,

    pending: computed(() => {
      value.get();

      return refreshes.pending();
    }),

    invalidate: refreshes.invalidate,
  };
}

export interface MetricPartsComputedOptions<Selection, Request, Key extends string, Metric>
  extends RefreshOptions<Selection, Request> {
  /**
   * The parts of a refresh, each the metrics that one request asks for. The parts are sent together, and each shows
   * its metrics as soon as it answers.
   */
  parts: readonly (readonly Key[])[];

  /**
   * Sends the request of one part. The signal, shared by all the parts of a refresh, drops them when a change of the
   * selection replaces the refresh.
   */
  requestPart: (request: Request, keys: readonly Key[], signal: AbortSignal) => Promise<Partial<Record<Key, Metric>>>;
}

export interface MetricPartsComputed<Selection, Key extends string, Metric>
  extends IAsyncComputed<Partial<Record<Key, Metric>> | undefined> {
  /**
   * The metrics that the running refresh has not answered yet. Each keeps the value of the previous refresh
   * meanwhile.
   */
  pendingKeys: IComputedValue<ReadonlySet<Key>>;

  /**
   * The selection that the value of a metric was answered for, which differs from the one now selected while the
   * refresh that replaced it has not answered the metric yet.
   */
  selectionOf: (key: Key) => Selection | undefined;
}

/**
 * The metrics of a view, as `metricsComputed`, sent as several requests in parallel. A refresh is all of its parts:
 * the next one waits until every part has settled, and a change of the selection drops every part. The view shows
 * the metrics of each part as it answers, rather than all of them once the slowest query is done. A part that fails
 * leaves its metrics empty, and does not hold back the others.
 */
export function metricPartsComputed<Selection, Request, Key extends string, Metric>({
  getSelection,
  getRequest,
  parts,
  requestPart,
}: MetricPartsComputedOptions<Selection, Request, Key, Metric>): MetricPartsComputed<Selection, Key, Metric> {
  const valueBox = observable.box<Partial<Record<Key, Metric>> | undefined>(undefined, { deep: false });
  const selectionsBox = observable.box<Partial<Record<Key, Selection>>>({}, { deep: false });
  const pendingKeysBox = observable.box<ReadonlySet<Key>>(new Set(), { deep: false });

  const fill = (keys: readonly Key[], answer: Partial<Record<Key, Metric>>, selection: Selection) => {
    const value: Partial<Record<Key, Metric>> = { ...valueBox.get() };
    const selections: Partial<Record<Key, Selection>> = { ...selectionsBox.get() };
    const pendingKeys = new Set(pendingKeysBox.get());

    for (const key of keys) {
      value[key] = answer[key];
      selections[key] = selection;
      pendingKeys.delete(key);
    }

    valueBox.set(value);
    selectionsBox.set(selections);
    pendingKeysBox.set(pendingKeys);
  };

  const refreshes = refreshesOneAtATime({
    getSelection,
    getRequest,
    begin: () => pendingKeysBox.set(new Set(parts.flat())),
    run: async (wanted, signal, show) => {
      await Promise.all(
        parts.map((keys) =>
          requestPart(wanted.request, keys, signal).then(
            (answer) => show(() => fill(keys, answer, wanted.selection)),
            // The metrics route answers a failure of the queries with no metrics, so a part rejects only when it is
            // dropped or main is not reached: it is shown as the route would show the failure.
            () => show(() => fill(keys, {}, wanted.selection)),
          ),
        ),
      );
    },
  });

  const value = computed(
    () => {
      refreshes.track();

      return valueBox.get();
    },
    { name: "value-of-metric-parts-computed", keepAlive: true },
  );

  return {
    value,

    pending: computed(() => {
      value.get();

      return refreshes.pending();
    }),

    pendingKeys: computed(() => {
      value.get();

      return pendingKeysBox.get();
    }),

    selectionOf: (key) => {
      value.get();

      return selectionsBox.get()[key];
    },

    invalidate: refreshes.invalidate,
  };
}
