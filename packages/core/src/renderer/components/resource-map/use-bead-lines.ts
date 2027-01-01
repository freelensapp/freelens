/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { isQuickToLead, type LedLines, type LinesToLead, leadLines, linesToLead } from "./bead-lines";

import type { CreateBeadWorker } from "./bead-worker";
import type { Layout, Point } from "./layout";
import type { PlacedBeads } from "./moved-beads";
import type { GraphView } from "./select-view";

export interface BeadLinesParams {
  /** The part of the view that has places. */
  readonly view: GraphView;
  readonly layout: Layout;
  /** Where the user dragged beads to. */
  readonly placed: PlacedBeads;
  /** The id of the bead that the user holds. */
  readonly draggedId?: string;
  readonly createBeadWorker: CreateBeadWorker;
}

const isSamePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

/**
 * The lines that go around beads. The layout has those of beads that nobody moved. With moved beads, all the lines find
 * their ways again when the user drops one, many of them in a worker. Until then, those of the dragged bead follow it,
 * and the others stay as they were.
 */
export const useBeadLines = ({ view, layout, placed, draggedId, createBeadWorker }: BeadLinesParams): LedLines => {
  const { positions } = placed;
  const toLead = useMemo((): LinesToLead | undefined => {
    const isMoved = [...positions].some(([id, position]) => {
      const laidOut = layout.positions.get(id);

      return laidOut && !isSamePoint(position, laidOut);
    });

    return isMoved ? linesToLead(view, layout, positions) : undefined;
  }, [view, layout, positions]);
  const dropped = draggedId === undefined ? toLead : undefined;
  const atOnce = useMemo(() => (dropped && isQuickToLead(dropped) ? leadLines(dropped) : undefined), [dropped]);
  const [arrived, setArrived] = useState<{ job: LinesToLead; lines: LedLines }>();
  const running = useRef<LinesToLead>(undefined);
  const [worker] = useState(() =>
    createBeadWorker((done) => {
      if ("lines" in done && running.current) setArrived({ job: running.current, lines: done.lines });
      running.current = undefined;
    }),
  );
  const isWaiting = dropped !== undefined && !atOnce && arrived?.job !== dropped;

  useEffect(() => worker.stop, [worker]);

  useEffect(() => {
    if (!isWaiting) return;

    running.current = dropped;
    worker.place([dropped]);

    return () => {
      if (running.current) worker.stop();
      running.current = undefined;
    };
  }, [worker, dropped, isWaiting]);

  const ready = toLead ? (atOnce ?? (dropped && arrived?.job === dropped ? arrived.lines : undefined)) : layout.lines;
  /** The last lines that were ready, and those of the layout that they were for. */
  const last = useRef({ lines: layout.lines, laidOut: layout.lines });

  useEffect(() => {
    if (ready) last.current = { lines: ready, laidOut: layout.lines };
  }, [ready, layout.lines]);

  const ofDragged = useMemo(() => {
    if (!toLead || draggedId === undefined) return undefined;

    const lines = toLead.lines.filter(({ source, target }) => source === draggedId || target === draggedId);
    const ofBead = { ...toLead, lines };

    return isQuickToLead(ofBead) ? leadLines(ofBead) : undefined;
  }, [toLead, draggedId]);
  const followed = useRef<LedLines>(undefined);

  useEffect(() => {
    if (ready) followed.current = undefined;
    else if (ofDragged) followed.current = ofDragged;
  }, [ready, ofDragged]);

  return useMemo(() => {
    if (ready) return ready;

    const { lines, laidOut } = last.current;
    const middles = new Map(toLead?.beads.map((bead) => [bead.id, bead]));
    const known = new Map([
      ...(laidOut === layout.lines ? lines : layout.lines),
      ...(ofDragged ?? followed.current ?? []),
    ]);

    // One that ends where its bead no longer is would lead to nothing.
    return new Map(
      view.edges.flatMap(({ id, source, target }) => {
        const line = known.get(id);
        const [from, to] = [middles.get(source), middles.get(target)];

        return line && from && to && isSamePoint(line.from, from) && isSamePoint(line.to, to) ? [[id, line]] : [];
      }),
    );
  }, [ready, toLead, ofDragged, view, layout.lines]);
};
