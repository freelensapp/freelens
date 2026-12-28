/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { createContainer, getInjectable } from "@ogre-tools/injectable";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BeadGroup, placeBeadGroup } from "./bead-layout";
import createBeadWorkerInjectable from "./create-bead-worker.injectable";

import type { Logger } from "@freelensapp/logger";

import type { BeadWorker } from "./bead-worker";

/** The workers that were started. Like real ones, they get and give copies. */
const started = vi.hoisted(
  () =>
    [] as {
      onmessage: ((event: any) => void) | null;
      onerror: ((event: any) => void) | null;
      sent: any[];
      terminate: () => void;
    }[],
);

vi.mock("./bead-layout.worker?worker", () => ({
  default: class {
    onmessage = null;
    onerror = null;
    sent: unknown[] = [];
    terminate = vi.fn();
    postMessage = (message: unknown) => this.sent.push(structuredClone(message));

    constructor() {
      started.push(this);
    }
  },
}));

const star = (key: string, size: number, pinned?: BeadGroup["pinned"]): BeadGroup => {
  const ids = Array.from({ length: size }, (_, index) => `${key}-${index}`);

  return { key, ids, links: ids.slice(1).map((id) => [ids[0], id] as const), pinned };
};

describe("the worker that places beads", () => {
  const onPlaced = vi.fn();
  const logError = vi.fn();
  const groups = [star("a", 40), star("b", 5, new Map([["b-0", { x: 10, y: 20 }]]))];
  const expected = groups.map((group) => [{ key: group.key, block: placeBeadGroup(group) }]);
  let worker: BeadWorker;
  /** What the code in the worker does with the first message. */
  const answer = ({ sent, onmessage }: (typeof started)[number], count: number) => {
    for (const group of sent[0].slice(0, count)) {
      onmessage?.({ data: structuredClone({ key: group.key, block: placeBeadGroup(group) }) });
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    started.length = 0;

    const di = createContainer("test");

    di.register(createBeadWorkerInjectable);
    di.register(
      getInjectable({
        id: "logger",
        instantiate: () => ({ error: logError }) as unknown as Logger,
        injectionToken: loggerInjectionToken,
      }),
    );
    worker = di.inject(createBeadWorkerInjectable)(onPlaced);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with the first group, and gives the same places as without it", () => {
    expect(started).toEqual([]);
    worker.place(groups);
    answer(started[0], 2);

    expect(onPlaced.mock.calls).toEqual(expected);
    worker.place(groups);
    expect(started).toHaveLength(1);
  });

  it("ends when it is stopped, with an answer that is on its way, and starts again for the next group", () => {
    worker.place(groups);

    const [first] = started;

    worker.stop();
    expect(first.terminate).toHaveBeenCalledOnce();
    answer(first, 1);
    expect(onPlaced).not.toHaveBeenCalled();

    worker.place(groups);
    expect(started).toHaveLength(2);
  });

  it("places in the window what a worker that fails did not, and everything after that", () => {
    worker.place(groups);
    answer(started[0], 1);
    started[0].onerror?.({ message: "no worker" });
    vi.runAllTimers();

    expect(logError).toHaveBeenCalledOnce();
    expect(onPlaced.mock.calls).toEqual(expected);

    worker.place(groups);
    vi.runAllTimers();
    expect(onPlaced.mock.calls).toEqual([...expected, ...expected]);
    expect(started).toHaveLength(1);

    worker.place(groups);
    worker.stop();
    vi.runAllTimers();
    expect(onPlaced).toHaveBeenCalledTimes(4);
  });
});
