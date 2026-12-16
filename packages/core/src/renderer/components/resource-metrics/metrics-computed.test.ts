/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { autorun, observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metricsComputed } from "./metrics-computed";

import type { IObservableValue } from "mobx";

import type { IAsyncComputed } from "../../../common/utils/async-computed";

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
