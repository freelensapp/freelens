/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MarkerType } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { withLitLines } from "./lit-lines";

import type { Edge } from "@xyflow/react";

describe("the lines of the node that has the attention", () => {
  const markerEnd = { type: MarkerType.ArrowClosed, color: "gray" };
  const line = (source: string, target: string): Edge => ({
    id: `${source} ${target}`,
    source,
    target,
    className: "uses",
    markerEnd,
  });
  const edges = [line("ingress", "service"), line("service", "web"), line("web", "secret")];

  it("stand out in both directions, over the other ones", () => {
    const lit = withLitLines(edges, "service");

    expect(lit.map(({ id, className }) => `${id}: ${className}`)).toEqual([
      "web secret: uses",
      "ingress service: uses lit",
      "service web: uses lit",
    ]);
    expect(lit.map((edge) => edge.markerEnd)).toEqual([
      markerEnd,
      { type: MarkerType.ArrowClosed, color: "var(--primary)" },
      { type: MarkerType.ArrowClosed, color: "var(--primary)" },
    ]);
  });

  it("leave the others as they are, so that they are not rendered again", () => {
    expect(withLitLines(edges, "service")[0]).toBe(edges[2]);
    expect(withLitLines(edges, "node without lines")).toBe(edges);
    expect(withLitLines(edges, undefined)).toBe(edges);
  });

  it("have no arrow where the others have none", () => {
    const [lit] = withLitLines([{ id: "a b", source: "a", target: "b" }], "a");

    expect(lit).toEqual({ id: "a b", source: "a", target: "b", className: "lit" });
  });
});
