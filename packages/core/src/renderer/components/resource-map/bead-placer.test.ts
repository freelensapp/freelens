/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { type BeadPlacer, createBeadPlacer, type LayoutPlan } from "./bead-placer";
import { doBeadJob } from "./bead-worker";

import type { BeadGroup } from "./bead-layout";
import type { LinesToLead } from "./bead-lines";
import type { DoneBeadJob } from "./bead-worker";
import type { Layout } from "./layout";

const groupOf = (key: string): BeadGroup => ({ key, ids: [key], links: [] });
/** A plan whose layout tells the groups that it was finished with. */
const planOf = (scope: string, ...keys: string[]): LayoutPlan => ({
  scope,
  groups: new Map(keys.map((key) => [key, groupOf(key)])),
  finish: (placed) => ({ blocks: new Map(placed) }) as unknown as Layout,
  toLead: () => ({ key: "lines", beads: [], lines: [] }),
});

/** The beads of a plan whose line has one of them in its way. */
const toLead: LinesToLead = {
  key: "lines",
  beads: [
    { id: "a", x: 0, y: 0, letters: 1 },
    { id: "between", x: 200, y: 0, letters: 7 },
    { id: "b", x: 400, y: 0, letters: 1 },
  ],
  lines: [{ id: "a b", source: "a", target: "b" }],
};
const withLines = (plan: LayoutPlan): LayoutPlan => ({ ...plan, toLead: () => toLead });

describe("the placer of the beads of a resource map", () => {
  /** What the worker has to do, in its order. */
  let waiting: string[];
  let answer: (done: DoneBeadJob) => void;
  let placer: BeadPlacer;
  const stop = vi.fn(() => {
    waiting = [];
  });
  const onPlaced = vi.fn();
  const workerDoes = (count = waiting.length) => {
    for (const key of waiting.splice(0, count)) {
      answer(doBeadJob(key === toLead.key ? toLead : groupOf(key)));
    }
  };
  const placedPlans = () => onPlaced.mock.calls.map(([plan]) => plan);

  beforeEach(() => {
    vi.clearAllMocks();
    waiting = [];
    placer = createBeadPlacer((onDone) => {
      answer = onDone;

      return { place: (jobs) => waiting.push(...jobs.map(({ key }) => key)), stop };
    }, onPlaced);
  });

  it("finishes a plan when all of its groups are placed", () => {
    const plan = planOf("map", "a", "b");

    placer.follow(plan);
    placer.follow(plan);
    expect(waiting).toEqual(["a", "b"]);
    workerDoes(1);
    expect(onPlaced).not.toHaveBeenCalled();
    workerDoes();

    expect(placedPlans()).toEqual([plan]);
    expect([...onPlaced.mock.calls[0][1].blocks.keys()]).toEqual(["a", "b"]);
  });

  it("goes on with what runs when the next plan needs it too", () => {
    const next = planOf("map", "a", "b");

    placer.follow(planOf("map", "a"));
    placer.follow(next);
    expect(stop).not.toHaveBeenCalled();
    expect(waiting).toEqual(["a", "b"]);
    workerDoes();
    expect(placedPlans()).toEqual([next]);
  });

  it("drops a plan for the next one, and keeps the groups of it that are placed and still needed", () => {
    const next = planOf("map", "a", "c");

    placer.follow(planOf("map", "a", "b"));
    workerDoes(1);
    placer.follow(next);
    expect(stop).toHaveBeenCalledOnce();
    expect(waiting).toEqual(["c"]);
    workerDoes();
    expect(placedPlans()).toEqual([next]);
  });

  it("finishes a plan at once when only what it does not need was still running", () => {
    const next = planOf("map", "a");

    placer.follow(planOf("map", "a", "b"));
    workerDoes(1);
    placer.follow(next);
    expect(waiting).toEqual([]);
    expect(placedPlans()).toEqual([next]);
  });

  it("gets to an end when the plans come faster than it places them, and starts none from places of before that", () => {
    const plans = ["a", "b", "c", "d", "e"].map((key) => planOf("map", key));

    for (const plan of plans) placer.follow(plan);
    // The first one was dropped, so the second one runs to its end.
    expect(stop).toHaveBeenCalledOnce();
    expect(waiting).toEqual(["b"]);
    workerDoes();
    expect(placedPlans()).toEqual([plans[1]]);
    // The others have the places from before the second one. The map comes with a plan from those that it has now.
    expect(waiting).toEqual([]);

    const latest = planOf("map", "e from b");

    placer.follow(latest);
    workerDoes();
    expect(placedPlans()).toEqual([plans[1], latest]);
  });

  it("drops everything for a plan of another scope, also what was to run to its end and the same groups", () => {
    const other = planOf("other map", "b");

    for (const key of ["a", "b", "c"]) placer.follow(planOf("map", key));
    placer.follow(other);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(waiting).toEqual(["b"]);
    workerDoes();
    expect(placedPlans()).toEqual([other]);
    expect(waiting).toEqual([]);
  });

  it("stops when the map needs no plan anymore, and when it closes", () => {
    placer.follow(planOf("map", "a"));
    placer.follow(undefined);
    expect(waiting).toEqual([]);

    placer.follow(planOf("map", "a"));
    expect(waiting).toEqual(["a"]);
    placer.stop();
    expect(waiting).toEqual([]);
    expect(onPlaced).not.toHaveBeenCalled();
  });

  describe("with lines to lead around the beads", () => {
    const placedLines = () => onPlaced.mock.calls.map(([, { lines }]) => [...lines.keys()]);

    it("leads them once the beads have their places, and finishes the plan with them", () => {
      const plan = withLines(planOf("map", "a", "b"));

      placer.follow(plan);
      expect(waiting).toEqual(["a", "b"]);
      workerDoes();
      expect(waiting).toEqual(["lines"]);
      expect(onPlaced).not.toHaveBeenCalled();

      placer.follow(plan);
      expect(waiting).toEqual(["lines"]);
      workerDoes();
      expect(placedPlans()).toEqual([plan]);
      expect(placedLines()).toEqual([["a b"]]);
      expect([...onPlaced.mock.calls[0][1].blocks.keys()]).toEqual(["a", "b"]);
    });

    it("starts with them when the map has places for all of its beads already", () => {
      const plan = withLines(planOf("map"));

      placer.follow(plan);
      expect(waiting).toEqual(["lines"]);
      workerDoes();
      expect(placedPlans()).toEqual([plan]);
    });

    it("drops those of a plan for the next one, whose beads can stand elsewhere, and keeps the places", () => {
      const next = withLines(planOf("map", "a"));

      placer.follow(withLines(planOf("map", "a")));
      workerDoes(1);
      placer.follow(next);
      expect(stop).toHaveBeenCalledOnce();
      // Only the lines of the next one, and no group again.
      expect(waiting).toEqual(["lines"]);
      workerDoes();
      expect(placedPlans()).toEqual([next]);
      expect(placedLines()).toEqual([["a b"]]);
    });

    it("gets to an end when the plans come faster than it leads them", () => {
      const plans = ["a", "b", "c", "d"].map((key) => withLines(planOf("map", key)));

      placer.follow(plans[0]);
      placer.follow(plans[1]);
      workerDoes(1);
      expect(waiting).toEqual(["lines"]);
      // The second one runs to its end, also with its lines.
      placer.follow(plans[2]);
      placer.follow(plans[3]);
      expect(stop).toHaveBeenCalledOnce();
      expect(waiting).toEqual(["lines"]);
      workerDoes();
      expect(placedPlans()).toEqual([plans[1]]);

      expect(waiting).toEqual([]);
      placer.follow(plans[3]);
      expect(waiting).toEqual(["d"]);
      workerDoes(1);
      workerDoes();
      expect(placedPlans()).toEqual([plans[1], plans[3]]);
      expect(waiting).toEqual([]);
    });

    it("drops them with a plan of another scope, and when the map needs no plan anymore", () => {
      const other = planOf("other map", "a");

      placer.follow(withLines(planOf("map", "a")));
      workerDoes(1);
      placer.follow(other);
      expect(waiting).toEqual(["a"]);
      workerDoes();
      expect(placedPlans()).toEqual([other]);
      expect(placedLines()).toEqual([[]]);

      placer.follow(withLines(planOf("map")));
      expect(waiting).toEqual(["lines"]);
      placer.follow(undefined);
      expect(waiting).toEqual([]);
      expect(onPlaced).toHaveBeenCalledOnce();
    });
  });
});
