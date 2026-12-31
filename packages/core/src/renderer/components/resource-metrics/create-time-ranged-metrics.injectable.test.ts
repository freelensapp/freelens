/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { autorun, computed, observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IObservableValue } from "mobx";

const nowMock = vi.fn();

vi.mock("mobx-utils", async (importOriginal) => {
  const actual = await importOriginal<object>();

  return {
    ...actual,
    now: (interval: number) => nowMock(interval),
  };
});

import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import selectedMetricsTimeRangeInjectable from "../cluster/overview/selected-metrics-time-range.injectable";
import { createTimeRangedMetricsInjectable } from "./create-time-ranged-metrics";

interface TestObject {
  getId: () => string;
}

type IsAny<T> = 0 extends 1 & T ? true : false;
type AssertFalse<T extends false> = T;

describe("createTimeRangedMetricsInjectable", () => {
  beforeEach(() => {
    nowMock.mockClear();
  });

  it("forwards selected start/end/range without subscribing to an extra refresh clock", async () => {
    const di = getDiForUnitTesting();
    const request = vi.fn().mockResolvedValue({});
    const timestampsGet = vi.fn(() => ({ start: 2000, end: 2100, range: 100 }));
    const object: TestObject = {
      getId: () => "resource-id",
    };

    const injectable = createTimeRangedMetricsInjectable<{ object: TestObject }, TestObject, unknown>({
      id: "test-time-ranged-metrics",
      getObject: ({ object }) => object,
      getObjectId: (resource) => resource.getId(),
      request: async ({ object, start, end, range }) => request({ object, start, end, range }),
    });
    type InjectableShouldNotBeAny = AssertFalse<IsAny<typeof injectable>>;
    const injectableShouldNotBeAny: InjectableShouldNotBeAny = false;

    expect(injectableShouldNotBeAny).toBe(false);

    di.register(injectable);

    di.override(
      selectedMetricsTimeRangeInjectable,
      () =>
        ({
          timestamps: {
            get: timestampsGet,
          },
          value: {
            get: () => ({ duration: 100 }),
          },
        }) as never,
    );

    di.inject(injectable, {
      object,
    }).value.get();

    expect(request).toHaveBeenCalledWith({
      object,
      start: 2000,
      end: 2100,
      range: 100,
    });
    expect(nowMock).not.toHaveBeenCalled();
    expect(timestampsGet).toHaveBeenCalled();
  });

  it("keys instances by object identity", () => {
    const di = getDiForUnitTesting();
    const objectA: TestObject = {
      getId: () => "resource-a",
    };
    const objectB: TestObject = {
      getId: () => "resource-b",
    };

    const injectable = createTimeRangedMetricsInjectable<{ object: TestObject }, TestObject, unknown>({
      id: "test-time-ranged-metrics-identity",
      getObject: ({ object }) => object,
      getObjectId: (resource) => resource.getId(),
      request: async () => ({}),
    });

    di.register(injectable);

    di.override(
      selectedMetricsTimeRangeInjectable,
      () =>
        ({
          timestamps: {
            get: () => ({ start: 2000, end: 2100, range: 100 }),
          },
          value: {
            get: () => ({ duration: 100 }),
          },
        }) as never,
    );

    const metricsForObjectA = di.inject(injectable, {
      object: objectA,
    });
    const metricsForObjectAAgain = di.inject(injectable, {
      object: objectA,
    });
    const metricsForObjectB = di.inject(injectable, {
      object: objectB,
    });

    expect(metricsForObjectAAgain).toBe(metricsForObjectA);
    expect(metricsForObjectB).not.toBe(metricsForObjectA);
  });

  describe("while the view is shown and a refresh runs", () => {
    let duration: IObservableValue<number>;
    let end: IObservableValue<number>;
    let signals: AbortSignal[];
    let dispose: () => void;

    beforeEach(() => {
      const di = getDiForUnitTesting();
      const injectable = createTimeRangedMetricsInjectable<{ object: TestObject }, TestObject, unknown>({
        id: "test-time-ranged-metrics-refresh",
        getObject: ({ object }) => object,
        getObjectId: (resource) => resource.getId(),
        request: ({ signal }) => {
          signals.push(signal);

          return new Promise(() => {});
        },
      });

      duration = observable.box(3600);
      end = observable.box(10_000);
      signals = [];

      di.register(injectable);
      di.override(
        selectedMetricsTimeRangeInjectable,
        () =>
          ({
            timestamps: computed(() => ({ start: end.get() - duration.get(), end: end.get(), range: duration.get() })),
            value: computed(() => ({ duration: duration.get() })),
          }) as never,
      );

      const metrics = di.inject(injectable, { object: { getId: () => "resource-id" } });

      dispose = autorun(() => metrics.value.get());
    });

    afterEach(() => {
      dispose();
    });

    it("sends nothing when the minute ticks", () => {
      runInAction(() => end.set(10_060));

      expect(signals).toHaveLength(1);
      expect(signals[0].aborted).toBe(false);
    });

    it("replaces the refresh, and cancels it, when the user selects another time range", () => {
      runInAction(() => duration.set(86_400));

      expect(signals).toHaveLength(2);
      expect(signals[0].aborted).toBe(true);
    });
  });
});
