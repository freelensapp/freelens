/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { autorun, observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metricPartsComputed, metricsComputed } from "./metrics-computed";

import type { IObservableValue } from "mobx";

import type { IAsyncComputed } from "../../../common/utils/async-computed";
import type { MetricPartsComputed } from "./metrics-computed";

interface Sent {
  request: { names: string[]; start: number };
  signal: AbortSignal;
  resolve: (value: string) => void;
}

describe("metricsComputed", () => {
  let selection: IObservableValue<string>;
  let names: IObservableValue<string[]>;
  let start: IObservableValue<number>;
  let sent: Sent[];
  let metrics: IAsyncComputed<string | undefined>;
  let dispose: () => void;

  const flush = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    selection = observable.box("1h");
    names = observable.box(["a", "b"]);
    start = observable.box(0);
    sent = [];
    metrics = metricsComputed({
      getSelection: () => selection.get(),
      // A new array on every read, as a node store gives
      getRequest: () => ({ names: names.get().slice(), start: start.get() }),
      request: (request, signal) =>
        new Promise<string>((resolve) => {
          sent.push({ request, signal, resolve });
        }),
    });
    dispose = autorun(() => metrics.value.get());
  });

  afterEach(() => {
    dispose();
  });

  it("sends nothing before the value is read", () => {
    const request = vi.fn(async () => "");

    metricsComputed({ getSelection: () => "", getRequest: () => ({}), request });

    expect(request).not.toHaveBeenCalled();
  });

  it("sends the request when the value is read", () => {
    expect(sent.map(({ request }) => request)).toEqual([{ names: ["a", "b"], start: 0 }]);
    expect(metrics.pending.get()).toBe(true);
  });

  it("shows the answer", async () => {
    sent[0].resolve("first");
    await flush();

    expect(metrics.value.get()).toBe("first");
    expect(metrics.pending.get()).toBe(false);
  });

  it("sends nothing for a request of the same contents", async () => {
    sent[0].resolve("first");
    await flush();

    runInAction(() => names.set(["a", "b"]));
    await flush();

    expect(sent).toHaveLength(1);
  });

  it("sends again when the request changes after the refresh settled", async () => {
    sent[0].resolve("first");
    await flush();

    runInAction(() => start.set(60));

    expect(sent.map(({ request }) => request)).toEqual([
      { names: ["a", "b"], start: 0 },
      { names: ["a", "b"], start: 60 },
    ]);
  });

  describe("when the request changes but not the selection while a refresh runs", () => {
    beforeEach(() => {
      runInAction(() => start.set(60));
      runInAction(() => names.set(["a", "b", "c"]));
    });

    it("sends nothing", () => {
      expect(sent).toHaveLength(1);
      expect(sent[0].signal.aborted).toBe(false);
    });

    it("shows the answer of the running refresh, and then sends the latest request alone", async () => {
      sent[0].resolve("first");
      await flush();

      expect(metrics.value.get()).toBe("first");
      expect(sent.map(({ request }) => request)).toEqual([
        { names: ["a", "b"], start: 0 },
        { names: ["a", "b", "c"], start: 60 },
      ]);
      expect(metrics.pending.get()).toBe(true);
    });
  });

  it("asks again after an invalidation once the running refresh settles", async () => {
    metrics.invalidate();
    await flush();

    expect(sent).toHaveLength(1);

    sent[0].resolve("first");
    await flush();

    expect(sent).toHaveLength(2);
  });

  describe("when the selection changes while a refresh runs", () => {
    beforeEach(() => {
      runInAction(() => selection.set("24h"));
    });

    it("cancels the running refresh, and sends the new one", () => {
      expect(sent).toHaveLength(2);
      expect(sent[0].signal.aborted).toBe(true);
      expect(sent[1].signal.aborted).toBe(false);
    });

    it("does not show the answer of the replaced refresh", async () => {
      sent[0].resolve("replaced");
      await flush();

      expect(metrics.value.get()).toBeUndefined();
      expect(metrics.pending.get()).toBe(true);

      sent[1].resolve("second");
      await flush();

      expect(metrics.value.get()).toBe("second");
      expect(sent).toHaveLength(2);
    });
  });
});

interface SentPart {
  request: { start: number };
  keys: readonly string[];
  signal: AbortSignal;
  resolve: (value: Partial<Record<string, string>>) => void;
  reject: (error: unknown) => void;
}

describe("metricPartsComputed", () => {
  let selection: IObservableValue<string>;
  let start: IObservableValue<number>;
  let sent: SentPart[];
  let metrics: MetricPartsComputed<string, string, string>;
  let dispose: () => void;

  const flush = () => new Promise((resolve) => setTimeout(resolve));
  const partOf = (key: string, from = 0) => {
    const part = sent.slice(from).find(({ keys }) => keys.includes(key));

    if (!part) {
      throw new Error(`no part of ${key} was sent`);
    }

    return part;
  };

  beforeEach(() => {
    selection = observable.box("1h");
    start = observable.box(0);
    sent = [];
    metrics = metricPartsComputed({
      getSelection: () => selection.get(),
      getRequest: () => ({ start: start.get() }),
      parts: [["fast", "fastCapacity"], ["slow"]],
      requestPart: (request, keys, signal) =>
        new Promise((resolve, reject) => {
          sent.push({ request, keys, signal, resolve, reject });
        }),
    });
    dispose = autorun(() => metrics.value.get());
  });

  afterEach(() => {
    dispose();
  });

  it("sends every part at once, all with the signal of the refresh", () => {
    expect(sent.map(({ keys }) => keys)).toEqual([["fast", "fastCapacity"], ["slow"]]);
    expect(sent[0].signal).toBe(sent[1].signal);
    expect(metrics.pendingKeys.get()).toEqual(new Set(["fast", "fastCapacity", "slow"]));
  });

  it("shows a part as soon as it answers, while a slow one is still running", async () => {
    partOf("fast").resolve({ fast: "1", fastCapacity: "2" });
    await flush();

    expect(metrics.value.get()).toEqual({ fast: "1", fastCapacity: "2" });
    expect(metrics.pendingKeys.get()).toEqual(new Set(["slow"]));
    expect(metrics.pending.get()).toBe(true);

    partOf("slow").resolve({ slow: "3" });
    await flush();

    expect(metrics.value.get()).toEqual({ fast: "1", fastCapacity: "2", slow: "3" });
    expect(metrics.pending.get()).toBe(false);
  });

  it("leaves the metrics of a failed part empty, and shows the others", async () => {
    partOf("slow").reject(new Error("unreachable"));
    partOf("fast").resolve({ fast: "1", fastCapacity: "2" });
    await flush();

    expect(metrics.value.get()).toEqual({ fast: "1", fastCapacity: "2", slow: undefined });
    expect(metrics.pendingKeys.get()).toEqual(new Set());
    expect(metrics.pending.get()).toBe(false);
  });

  describe("when the minute ticks while a slow part runs", () => {
    beforeEach(async () => {
      partOf("fast").resolve({ fast: "1", fastCapacity: "2" });
      await flush();

      runInAction(() => start.set(60));
      await flush();
    });

    it("sends nothing until the slow part settles", () => {
      expect(sent).toHaveLength(2);
      expect(sent[1].signal.aborted).toBe(false);
    });

    it("sends every part of the next refresh once the slow part settles", async () => {
      partOf("slow").resolve({ slow: "3" });
      await flush();

      expect(sent.slice(2).map(({ keys, request }) => [keys, request])).toEqual([
        [["fast", "fastCapacity"], { start: 60 }],
        [["slow"], { start: 60 }],
      ]);
    });

    it("keeps the value of the previous refresh for a part until it answers again", async () => {
      partOf("slow").resolve({ slow: "3" });
      await flush();

      partOf("fast", 2).resolve({ fast: "4", fastCapacity: "5" });
      await flush();

      expect(metrics.value.get()).toEqual({ fast: "4", fastCapacity: "5", slow: "3" });
      expect(metrics.pendingKeys.get()).toEqual(new Set(["slow"]));
    });
  });

  describe("when the selection changes while a refresh runs", () => {
    beforeEach(async () => {
      partOf("fast").resolve({ fast: "1", fastCapacity: "2" });
      await flush();

      runInAction(() => selection.set("24h"));
    });

    it("cancels every part of the running refresh, and sends the new one", () => {
      expect(sent.slice(0, 2).every(({ signal }) => signal.aborted)).toBe(true);
      expect(sent.slice(2).map(({ keys }) => keys)).toEqual([["fast", "fastCapacity"], ["slow"]]);
      expect(sent.slice(2).some(({ signal }) => signal.aborted)).toBe(false);
    });

    it("does not show what a part of the replaced refresh answers", async () => {
      partOf("slow").resolve({ slow: "replaced" });
      await flush();

      expect(metrics.value.get()).toEqual({ fast: "1", fastCapacity: "2" });
      expect(metrics.pendingKeys.get()).toEqual(new Set(["fast", "fastCapacity", "slow"]));
    });

    it("tells which selection each value was answered for", async () => {
      expect(metrics.selectionOf("fast")).toBe("1h");

      partOf("fast", 2).resolve({ fast: "4", fastCapacity: "5" });
      await flush();

      expect(metrics.selectionOf("fast")).toBe("24h");
      expect(metrics.selectionOf("slow")).toBeUndefined();
    });
  });
});
