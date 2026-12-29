/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isQuickToLead, type LedLines, leadLines, linesToLead, noLedLines } from "./bead-lines";
import { type BeadJob, type CreateBeadWorker, doBeadJob } from "./bead-worker";
import { type Layout, layoutView, type Point } from "./layout";
import { type BeadLinesParams, useBeadLines } from "./use-bead-lines";

import type { ResourceMapGroupBy } from "./grouping";
import type { PlacedBeads } from "./moved-beads";
import type { GraphView, ViewNode } from "./select-view";

const node = (kind: string, name: string): ViewNode => ({
  id: `${kind}/${name}`,
  type: "object",
  apiVersion: "v1",
  kind,
  label: name,
  namespace: "shop",
  home: "shop",
  health: "ok",
});
/** As many Deployments with a pod each, and a Secret that all of them use. Each kind has its frame. */
const mapOf = (size: number, groupBy: ResourceMapGroupBy = "kind") => {
  const secret = node("Secret", "shared");
  const deployments = Array.from({ length: size }, (_, index) => node("Deployment", `${index}`));
  const pods = deployments.map(({ label }) => node("Pod", label));
  const nodes = [secret, ...deployments, ...pods];
  const link = ({ id: source }: ViewNode, { id: target }: ViewNode, label: string) => ({
    id: `${source} ${target}`,
    source,
    target,
    label,
  });
  const view: GraphView = {
    nodes,
    edges: deployments.flatMap((each, index) => [link(each, secret, "uses"), link(each, pods[index], "owns")]),
    total: nodes.length,
    omitted: 0,
    omittedProblems: [],
    collapsed: false,
    opened: new Set(),
  };

  return { view, layout: layoutView(view, { style: "beads", groupBy }) };
};
const placedAt = (layout: Layout, moved: Record<string, Point> = {}): PlacedBeads => ({
  positions: new Map(Object.entries(moved)),
  width: layout.width,
  height: layout.height,
});
const placeOf = ({ positions }: Layout, id: string) => positions.get(id) as Point;
/** The lines that the map has when the beads are at these places from the beginning. */
const expectedLines = ({ view, layout }: ReturnType<typeof mapOf>, moved: Record<string, Point>) =>
  leadLines(linesToLead(view, layout, placedAt(layout, moved).positions));
const linesOf = (lines: LedLines) => Object.fromEntries(lines);

describe("the lines around beads that the user moves", () => {
  /** What the worker has to do. */
  let waiting: BeadJob[];
  let answer: Parameters<CreateBeadWorker>[0];
  const stop = vi.fn(() => {
    waiting = [];
  });
  const createBeadWorker: CreateBeadWorker = (onDone) => {
    answer = onDone;

    return { place: (jobs) => waiting.push(...jobs), stop };
  };
  const arrive = () =>
    act(() => {
      for (const job of waiting.splice(0)) answer(doBeadJob(job));
    });
  const renderLines = ({ view, layout }: ReturnType<typeof mapOf>) => {
    const { result, rerender, unmount } = renderHook((params: BeadLinesParams) => useBeadLines(params), {
      initialProps: { view, layout, placed: placedAt(layout), createBeadWorker } as BeadLinesParams,
    });

    return {
      result,
      unmount,
      /** Puts beads at places, one of which the user can still hold. */
      move: (moved: Record<string, Point>, draggedId?: string) =>
        rerender({ view, layout, placed: placedAt(layout, moved), draggedId, createBeadWorker }),
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    waiting = [];
  });

  describe("of a map with few of them", () => {
    const map = mapOf(3);
    const { view, layout } = map;
    const secret = "Secret/shared";
    /** A Deployment whose line to the Secret has nothing in its way, and another one. */
    const user = view.edges.find(({ id, target }) => target === secret && !layout.lines.has(id))?.source as string;
    const other = view.edges.find(({ source }) => source !== user)?.source as string;
    const id = `${user} ${secret}`;
    /** On the line, in the middle between its two beads. */
    const inTheWay = {
      x: (placeOf(layout, user).x + placeOf(layout, secret).x) / 2,
      y: (placeOf(layout, user).y + placeOf(layout, secret).y) / 2,
    };

    it("are those of the layout until a bead moves", () => {
      const { result, move } = renderLines(map);

      expect(result.current).toBe(layout.lines);
      // It was dropped where it was.
      move({ [other]: placeOf(layout, other) });
      expect(result.current).toBe(layout.lines);
      expect(waiting).toEqual([]);
    });

    it("go around a bead once it is dropped into their way, and no more once it is taken out of it", () => {
      const { result, move } = renderLines(map);

      expect(result.current.has(id)).toBe(false);

      move({ [other]: inTheWay }, other);
      // It passes over the line while the user holds it.
      expect(result.current.has(id)).toBe(false);

      move({ [other]: inTheWay });
      expect(result.current.get(id)?.path).toContain("A");
      expect(linesOf(result.current)).toEqual(linesOf(expectedLines(map, { [other]: inTheWay })));

      move({ [other]: placeOf(layout, other) }, other);
      move({ [other]: placeOf(layout, other) });
      expect(result.current.has(id)).toBe(false);
      expect(waiting).toEqual([]);
    });

    it("follow the bead that they end at while the user drags it, around the others", () => {
      const { result, move } = renderLines(map);
      const at = placeOf(layout, user);

      move({ [other]: inTheWay });
      for (const x of [10, 20]) {
        const moved = { [other]: inTheWay, [user]: { x: at.x, y: at.y + x } };

        move(moved, user);
        expect(result.current.get(id)).toEqual(expectedLines(map, moved).get(id));
        expect(result.current.has(id)).toBe(true);
      }
    });

    it("are none on a map without lines", () => {
      const alone = { view: { ...view, edges: [] }, layout: { ...layout, lines: noLedLines } };
      const { result, move } = renderLines(alone);

      move({ [other]: inTheWay });
      expect(result.current.size).toBe(0);
    });
  });

  describe.each(["none", "namespace"] as const)("of a map that is grouped by %s", (groupBy) => {
    const map = mapOf(3, groupBy);
    const { layout } = map;
    const [user, other, secret] = ["Deployment/0", "Deployment/1", "Secret/shared"];
    const id = `${user} ${secret}`;
    const inTheWay = {
      x: (placeOf(layout, user).x + placeOf(layout, secret).x) / 2,
      y: (placeOf(layout, user).y + placeOf(layout, secret).y) / 2,
    };

    it("go around a bead that is dropped onto them, and are straight again without it", () => {
      const { result, move } = renderLines(map);

      expect(result.current.size).toBe(0);

      move({ [other]: inTheWay }, other);
      move({ [other]: inTheWay });
      expect(result.current.get(id)?.path).toContain("A");

      move({ [other]: placeOf(layout, other) }, other);
      move({ [other]: placeOf(layout, other) });
      expect(result.current.size).toBe(0);
      expect(waiting).toEqual([]);
    });
  });

  describe("of a map with many of them", () => {
    const map = mapOf(40);
    const { view, layout } = map;
    const [first, second, secret] = ["Deployment/3", "Deployment/20", "Secret/shared"];
    const besides = (id: string, x: number, y: number) => ({
      x: placeOf(layout, id).x + x,
      y: placeOf(layout, id).y + y,
    });
    const [moved, movedAgain] = [
      { [first]: besides(first, 44, 40) },
      { [first]: besides(first, 44, 40), [second]: besides(second, -44, 40) },
    ];
    const endsAt = (bead: string) => (id: string) => id.split(" ").includes(bead);

    it("arrive from the worker, and the ones before stay until then, except for those of the bead", () => {
      expect(isQuickToLead(linesToLead(view, layout))).toBe(false);
      expect([...layout.lines.keys()].some(endsAt(first))).toBe(true);

      const { result, move } = renderLines(map);

      move(moved);
      expect(waiting).toHaveLength(1);

      const others = [...layout.lines].filter(([id]) => !endsAt(first)(id));

      expect(linesOf(result.current)).toEqual(Object.fromEntries(others));
      arrive();
      expect(linesOf(result.current)).toEqual(linesOf(expectedLines(map, moved)));
      expect(waiting).toEqual([]);
    });

    it("start only when the user drops the bead, whose lines follow it until all of them arrive", () => {
      const { result, move } = renderLines(map);
      const ofFirst = () => [...result.current].filter(([id]) => endsAt(first)(id));

      move(moved, first);
      expect(waiting).toEqual([]);

      const during = ofFirst();

      expect(during.length).toBeGreaterThan(0);
      expect(during.map(([, { from }]) => from)).not.toContainEqual(layout.lines.get(during[0][0])?.from);

      move(moved);
      expect(waiting).toHaveLength(1);
      expect(ofFirst()).toEqual(during);
      arrive();
      expect(linesOf(result.current)).toEqual(linesOf(expectedLines(map, moved)));
    });

    it("are dropped when the user moves another bead, and only the last ones arrive", () => {
      const { result, move } = renderLines(map);

      move(moved);

      const [old] = waiting;

      move(movedAgain);
      expect(stop).toHaveBeenCalledOnce();
      expect(waiting).toHaveLength(1);
      expect(waiting[0]).not.toBe(old);
      arrive();
      expect(linesOf(result.current)).toEqual(linesOf(expectedLines(map, movedAgain)));

      // The worker had nothing to do anymore.
      move(moved, second);
      expect(stop).toHaveBeenCalledOnce();
    });

    it("are those of the layout at once when the beads go back, and the worker stops", () => {
      const { result, move, unmount } = renderLines(map);

      move(moved);
      move({});
      expect(stop).toHaveBeenCalledOnce();
      expect(waiting).toEqual([]);
      expect(result.current).toBe(layout.lines);

      unmount();
      expect(stop).toHaveBeenCalledTimes(2);
    });

    it("never lead a line to where its bead no longer is", () => {
      const { result, move } = renderLines(map);

      move({ [secret]: besides(secret, 60, 0) });
      expect([...result.current.keys()].filter(endsAt(secret))).toEqual([]);
      arrive();
      expect([...result.current.keys()].filter(endsAt(secret)).length).toBeGreaterThan(0);
    });
  });
});
